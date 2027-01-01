import { YIELD_TO_UI } from '@budgie/contracts';
import {
    IMPORT_PRESETS,
    ImportColumnMapFormValues,
    ImportColumnMapSchema,
    ImporterColumnMapInterface,
    ImportPresetEnum
} from '@budgie/import-export';
import { useAtomSubscribe, useAtomValue } from '@effect/atom-react/Hooks';
import { standardSchemaResolver } from '@hookform/resolvers/standard-schema';
import { msg, plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Schema from 'effect/Schema';
import { NotificationFeedbackType } from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';

import { BottomChromeInsetProvider, ScreenChromeFrame } from '@rnw-community/react-native-screen-chrome';
import { getErrorMessage, isDefined, isNotEmptyString, isPositiveNumber } from '@rnw-community/shared';

import { FixedChromeHeader } from '../../@generic/component/fixed-chrome-header/fixed-chrome-header';
import { GoBackButton } from '../../@generic/component/go-back-button/go-back-button';
import { GroupedListSection } from '../../@generic/component/grouped-list-section/grouped-list-section';
import { GroupedSurface } from '../../@generic/component/grouped-surface/grouped-surface';
import { FIXED_TITLE_CHROME_CONFIG } from '../../@generic/constant/fixed-title-chrome-config.constant';
import { useRunWhenFocused } from '../../@generic/hook/use-run-when-focused.hook';
import { useScreenFlight } from '../../@generic/hook/use-screen-flight.hook';
import { useVibration } from '../../@generic/hook/use-vibration.hook';
import { ScreenChromeThemeProvider } from '../../@generic/provider/screen-chrome-theme.provider';
import { Workload } from '../../@generic/service/workload.service';
import { createLazyServiceLoader } from '../../@generic/utils/create-lazy-service-loader.util';
import { showErrorToast } from '../../@generic/utils/show-error-toast/show-error-toast';
import { toastOnFailure } from '../../@generic/utils/toast-on-failure.util';
import { ImportColumnMapField } from '../../import/components/import-column-map-field/import-column-map-field';
import { ImportPresetPicker } from '../../import/components/import-preset-picker/import-preset-picker';
import { ImportScreenFooter } from '../../import/components/import-screen-footer/import-screen-footer';
import { ImportScreenScroll } from '../../import/components/import-screen-scroll/import-screen-scroll';
import { EMPTY_IMPORT_CSV } from '../../import/constant/empty-import-csv.constant';
import { importCsvAtom } from '../../import/constant/import-csv-atom.constant';
import { getImportMatchDescription } from '../../import/utils/get-import-match-description.util';
import { getImportRequiredFooter } from '../../import/utils/get-import-required-footer.util';
import { RecurringRefreshModeEnum } from '../../recurring/enum/recurring-refresh-mode.enum';
import { scheduleRecurringRefresh } from '../../recurring/utils/schedule-recurring-refresh.util';
import { RuleApplicationDrainerService } from '../../rule/service/rule-application-drainer.service';

const IMPORT_COLUMN_FIELDS = [
    { name: 'toAccount', label: msg`To account`, isRequired: true },
    { name: 'category', label: msg`Category`, isRequired: true },
    { name: 'operatedAt', label: msg`Date`, isRequired: true },
    { name: 'toAmount', label: msg`Amount`, isRequired: true },
    { name: 'toCurrency', label: msg`To currency`, isRequired: true },
    { name: 'externalId', label: msg`External ID`, isRequired: false },
    { name: 'fromAccount', label: msg`From account`, isRequired: false },
    { name: 'fromCurrency', label: msg`From currency`, isRequired: false },
    { name: 'fromAmount', label: msg({ message: 'From amount', context: 'CSV import source amount column' }), isRequired: false },
    { name: 'comment', label: msg`Comment`, isRequired: false },
    { name: 'mcc', label: msg`MCC`, isRequired: false }
] as const;

const IMPORT_COLUMN_SECTIONS = [
    { title: msg`Required`, isRequired: true },
    { title: msg`Optional`, isRequired: false }
] as const;

const withImporterService = createLazyServiceLoader(
    () => import('@budgie/import-export'),
    ({ ImporterService }) => ({ service: ImporterService, layer: ImporterService.layer })
);

const runImportCsv = (columnMap: ImporterColumnMapInterface, csvText: string) =>
    withImporterService(importerService =>
        Effect.gen(function* () {
            const ruleApplicationDrainerService = yield* RuleApplicationDrainerService;

            yield* YIELD_TO_UI;
            const { transactionIds, transactions, rowErrors } = yield* (yield* Workload).runForeground(
                importerService.replaceAll(columnMap, csvText)
            );
            yield* ruleApplicationDrainerService.enqueueTransactions(transactionIds, transactions);
            yield* scheduleRecurringRefresh(RecurringRefreshModeEnum.FULL);

            return { importedCount: transactionIds.length, failedCount: rowErrors.length };
        })
    );

// eslint-disable-next-line max-lines-per-function, max-statements
export default function ImportScreen() {
    const { fileUri } = useLocalSearchParams<{ fileUri?: string }>();

    const { t } = useLingui();
    const runWhenFocused = useRunWhenFocused();
    const handleGoBack = () => void router.back();

    const csvAtom = importCsvAtom(isNotEmptyString(fileUri) ? fileUri : null);
    const importCsvResult = useAtomValue(csvAtom);
    const { csvText, headers, headersSet, rowCount, samples, detectedPreset, matchedByName, matchedColumns, sampleMatchedColumns } =
        AsyncResult.getOrElse(importCsvResult, () => EMPTY_IMPORT_CSV);
    const isReadingFile = AsyncResult.isWaiting(importCsvResult);
    const { finishWhenFocused, isLoading: isImporting, run } = useScreenFlight();
    const [hapticNotification] = useVibration();
    const isLoading = isReadingFile || isImporting;
    const processedFileUri = useRef<string | null>(null);
    const [selectedPreset, setSelectedPreset] = useState<ImportPresetEnum | undefined>();

    const schemaWithHeaders = ImportColumnMapSchema.check(
        Schema.makeFilter(data =>
            IMPORT_COLUMN_FIELDS.filter(
                ({ isRequired, name }) => isRequired && !(isNotEmptyString(data[name]) && headersSet.has(data[name]))
            ).map(({ name }) => ({
                path: [name],
                issue: t`Select a valid column`
            }))
        )
    );

    const { control, handleSubmit, reset } = useForm<ImportColumnMapFormValues>({
        resolver: standardSchemaResolver(Schema.toStandardSchemaV1(schemaWithHeaders)),
        defaultValues: EMPTY_IMPORT_CSV.matchedColumns,
        mode: 'onSubmit'
    });

    const formValues = useWatch({ control });
    const selectedHeaders = Object.values(formValues).filter(isNotEmptyString);

    const handlePresetSelect = (preset: ImportPresetEnum | undefined) => {
        if (!isDefined(preset) && !isDefined(selectedPreset)) {
            return;
        }

        setSelectedPreset(preset);
        reset(isNotEmptyString(preset) ? IMPORT_PRESETS[preset] : matchedColumns);
    };

    const handleStartImport = (columnMap: ImporterColumnMapInterface) =>
        run(
            runImportCsv(columnMap, csvText).pipe(
                Effect.tap(({ importedCount, failedCount }) =>
                    Effect.sync(() => {
                        if (isPositiveNumber(failedCount)) {
                            showErrorToast(t`CSV import`, t`${importedCount} imported, ${failedCount} failed`);
                        } else {
                            hapticNotification(NotificationFeedbackType.Success);
                        }
                    })
                ),
                Effect.tap(() => finishWhenFocused(handleGoBack)),
                toastOnFailure(t`Could not import CSV file`)
            )
        );

    useAtomSubscribe(
        csvAtom,
        result => {
            if (AsyncResult.isSuccess(result) && isNotEmptyString(fileUri) && processedFileUri.current !== fileUri) {
                processedFileUri.current = fileUri;
                const { detectedPreset: nextPreset, matchedColumns: nextMatchedColumns } = result.value;

                setSelectedPreset(nextPreset);
                reset(isNotEmptyString(nextPreset) ? IMPORT_PRESETS[nextPreset] : nextMatchedColumns);
            }

            if (AsyncResult.isFailure(result)) {
                showErrorToast(t`Could not read CSV file`, result.cause.pipe(Cause.squash, getErrorMessage));
                runWhenFocused(handleGoBack);
            }
        },
        { immediate: true }
    );

    const missingRequiredFields = IMPORT_COLUMN_FIELDS.filter(
        ({ isRequired, name }) => isRequired && !(isNotEmptyString(formValues[name]) && headersSet.has(formValues[name]))
    );
    const unmappedRequiredCount = missingRequiredFields.length;
    const isImportDisabled = isPositiveNumber(unmappedRequiredCount) || isLoading;
    const requiredFooter = getImportRequiredFooter(unmappedRequiredCount, t);
    const missingFieldLabels = missingRequiredFields.map(({ label }) => t(label)).join(', ');
    const accessibilityHint = isPositiveNumber(unmappedRequiredCount) ? t`Choose columns for ${missingFieldLabels}` : '';
    const matchDescription = getImportMatchDescription(matchedByName, sampleMatchedColumns, t);
    const buttonContent = t({ message: plural(rowCount, { one: 'Import # transaction', other: 'Import # transactions' }) });

    return (
        <GroupedSurface>
            <ScreenChromeThemeProvider config={FIXED_TITLE_CHROME_CONFIG}>
                <BottomChromeInsetProvider>
                    <ScreenChromeFrame>
                        <ImportScreenScroll>
                            <ImportPresetPicker
                                key={fileUri}
                                detectedPreset={detectedPreset}
                                selectedPreset={selectedPreset}
                                onPresetSelect={handlePresetSelect}
                                hasMappedColumns={isPositiveNumber(selectedHeaders.length)}
                                matchDescription={matchDescription}
                            />
                            {IMPORT_COLUMN_SECTIONS.map(({ title, isRequired }) => {
                                const sectionFooter = isRequired ? requiredFooter : null;

                                return (
                                    <GroupedListSection key={String(isRequired)} title={t(title)} footer={sectionFooter}>
                                        {IMPORT_COLUMN_FIELDS.filter(field => field.isRequired === isRequired).map(({ name, label }) => (
                                            <ImportColumnMapField
                                                key={name}
                                                control={control}
                                                name={name}
                                                label={t(label)}
                                                headers={headers}
                                                samples={samples}
                                                selectedHeaders={selectedHeaders}
                                                isRequired={isRequired}
                                            />
                                        ))}
                                    </GroupedListSection>
                                );
                            })}
                        </ImportScreenScroll>
                        <FixedChromeHeader title={t`Map CSV columns`} leading={<GoBackButton onPress={handleGoBack} />} />
                        <ImportScreenFooter
                            buttonContent={buttonContent}
                            accessibilityHint={accessibilityHint}
                            onImport={handleSubmit(handleStartImport)}
                            isDisabled={isImportDisabled}
                            isLoading={isLoading}
                            missingRequiredCount={unmappedRequiredCount}
                        />
                    </ScreenChromeFrame>
                </BottomChromeInsetProvider>
            </ScreenChromeThemeProvider>
        </GroupedSurface>
    );
}
