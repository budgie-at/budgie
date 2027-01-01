import { RecurringService } from '@budgie/recurring';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';

import { isNotEmptyArray } from '@rnw-community/shared';

import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { LoadingContent } from '../../../@generic/component/loading-content/loading-content';
import { ScrollableSheetCard } from '../../../@generic/component/scrollable-sheet-card/scrollable-sheet-card';
import { SearchablePageErrorState } from '../../../@generic/component/searchable-page-error-state/searchable-page-error-state';
import { SheetTitleRow } from '../../../@generic/component/sheet-title-row/sheet-title-row';
import { MORPHING_SHEET_SELECTOR_HEIGHT_RATIO } from '../../../@generic/constant/morphing-sheet-height-ratio.constant';
import { useMorphingSheetCommit } from '../../../@generic/hook/use-morphing-sheet-commit.hook';
import { useSingleFlight } from '../../../@generic/hook/use-single-flight.hook';
import { toastOnFailure } from '../../../@generic/utils/toast-on-failure.util';
import { MakeRecurringResultKindEnum } from '../../enum/make-recurring-result-kind.enum';
import { RecurringRefreshModeEnum } from '../../enum/recurring-refresh-mode.enum';
import { useRecurringFittingSeries } from '../../hook/use-recurring-fitting-series.hook';
import { scheduleRecurringRefresh } from '../../utils/schedule-recurring-refresh.util';
import { MakeRecurringCreateRow } from '../make-recurring-create-row/make-recurring-create-row';
import { MakeRecurringFittingRow } from '../make-recurring-fitting-row/make-recurring-fitting-row';
import { MakeRecurringSourceRow } from '../make-recurring-source-row/make-recurring-source-row';

import { MakeRecurringSheetSelector } from './make-recurring-sheet.selector';

import type { MakeRecurringResultType } from '../../interface/make-recurring-result.type';
import type { RecurringSeriesListItemInterface } from '@budgie/recurring';

interface Props {
    readonly transactionId: number;
    readonly onCommit: (result: MakeRecurringResultType) => void;
}

const addTransactionToSeries = (seriesId: number, transactionId: number, onAdded: () => void) =>
    Effect.gen(function* () {
        const recurringService = yield* RecurringService;

        yield* recurringService.addTransaction(seriesId, transactionId);
        yield* scheduleRecurringRefresh(RecurringRefreshModeEnum.RECENT);
        yield* Effect.sync(onAdded);
    });

export const MakeRecurringSheet = ({ transactionId, onCommit }: Props) => {
    const { t } = useLingui();
    const { now, fittingSeries, isLoading, isFailed, retry } = useRecurringFittingSeries(transactionId);
    const addFlight = useSingleFlight();
    const commit = useMorphingSheetCommit(onCommit);

    const handleCreate = () => void commit({ kind: MakeRecurringResultKindEnum.CREATE });

    const handleSelect = ({ id, title }: RecurringSeriesListItemInterface) =>
        void addFlight.run(
            addTransactionToSeries(
                id,
                transactionId,
                () => void commit({ kind: MakeRecurringResultKindEnum.ADDED, seriesId: id, seriesTitle: title })
            ).pipe(toastOnFailure(t`Could not add to recurring payment.`))
        );

    const isBusy = isLoading || addFlight.isLoading;
    const existingSection = isNotEmptyArray(fittingSeries) ? (
        <GroupedListSection title={t`Add to an existing payment`}>
            {fittingSeries.map(series => (
                <MakeRecurringFittingRow key={series.id} series={series} onSelect={handleSelect} now={now} />
            ))}
        </GroupedListSection>
    ) : null;

    return (
        <ScrollableSheetCard
            header={<SheetTitleRow title={t`Make recurring`} />}
            ratio={MORPHING_SHEET_SELECTOR_HEIGHT_RATIO}
            testID={MakeRecurringSheetSelector.Page}
        >
            <LoadingContent isLoading={isBusy} containerClassName="min-h-[120px]" className="gap-y-5xl px-3xl">
                <MakeRecurringSourceRow transactionId={transactionId} />
                {isFailed ? (
                    <SearchablePageErrorState onRetry={retry} />
                ) : (
                    <>
                        {existingSection}
                        <GroupedListSection>
                            <MakeRecurringCreateRow onPress={handleCreate} />
                        </GroupedListSection>
                    </>
                )}
            </LoadingContent>
        </ScrollableSheetCard>
    );
};
