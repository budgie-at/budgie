import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import * as Predicate from 'effect/Predicate';
import * as DocumentPicker from 'expo-document-picker';
import { useState } from 'react';
import Toast from 'react-native-toast-message';

import { isDefined, isNotEmptyString, isPositiveNumber } from '@rnw-community/shared';

import { useProcessingHaptic } from '../../@generic/hook/use-processing-haptic.hook';
import { useSingleFlight } from '../../@generic/hook/use-single-flight.hook';
import { showErrorToast } from '../../@generic/utils/show-error-toast/show-error-toast';
import { toastOnFailure } from '../../@generic/utils/toast-on-failure.util';
import { StatementImportErrorTagEnum } from '../enum/statement-import-error-tag.enum';
import { QuickImportConfigInterface } from '../interface/quick-import-config.interface';

import type { FileBankSyncImportResultInterface } from '@budgie/sync';

interface QuickImportResult {
    readonly isLoading: boolean;
    readonly handleQuickImport: () => void;
}

const runQuickImportFromPicker = (
    config: QuickImportConfigInterface,
    onImportStarted: () => void,
    onImportFinished: () => void,
    onImportCompleted: (importResult: FileBankSyncImportResultInterface) => void
) =>
    Effect.gen(function* () {
        const result = yield* Effect.promise(() => DocumentPicker.getDocumentAsync({ type: config.mimeType, copyToCacheDirectory: true }));
        const uri = result.assets?.at(0)?.uri;

        if (result.canceled || !isNotEmptyString(uri)) {
            return;
        }

        onImportStarted();
        const importResult = yield* config.importHandler(uri).pipe(Effect.ensuring(Effect.sync(onImportFinished)));
        onImportCompleted(importResult);
    });

export const useQuickImport = (config: QuickImportConfigInterface | null): QuickImportResult => {
    const { t } = useLingui();

    const { isLoading, run } = useSingleFlight();
    const [isImporting, setIsImporting] = useState(false);

    useProcessingHaptic(isImporting);

    const showImportDoneToast = (importResult: FileBankSyncImportResultInterface) => {
        const { skippedTransactionCount } = importResult;
        const hasAccounts = isPositiveNumber(importResult.accountCount) || isPositiveNumber(skippedTransactionCount);
        const hasNewTransactions = isPositiveNumber(importResult.newTransactionCount);

        if (!hasAccounts) {
            Toast.show({
                type: 'success',
                text1: t`No matching accounts`,
                text2: t`No enabled accounts were found in this file`
            });

            return;
        }

        const title = hasNewTransactions ? t`Transactions imported` : t`No new transactions`;
        const { newTransactionCount } = importResult;
        const { existingTransactionCount } = importResult;
        const { parsedTransactionCount } = importResult;
        const message = isPositiveNumber(skippedTransactionCount)
            ? t`${newTransactionCount} new, ${existingTransactionCount} already imported, ${skippedTransactionCount} skipped without a matching account`
            : t`${newTransactionCount} new, ${existingTransactionCount} already imported, ${parsedTransactionCount} checked`;

        Toast.show({ type: 'success', text1: title, text2: message });
    };

    const handleQuickImport = () => {
        if (!isDefined(config)) {
            return;
        }

        void run(
            runQuickImportFromPicker(
                config,
                () => {
                    Toast.show({ type: 'info', text1: t`Import started`, text2: t`Budgie will notify you when it finishes` });
                    setIsImporting(true);
                },
                () => void setIsImporting(false),
                showImportDoneToast
            ).pipe(
                Effect.catchIf(Predicate.isTagged(StatementImportErrorTagEnum.ACCOUNT_UNAVAILABLE), () =>
                    Effect.sync(() => {
                        showErrorToast(t`Account not connected`, t`This account is no longer connected. Reconnect it and import again.`);
                    })
                ),
                Effect.catchIf(Predicate.isTagged(StatementImportErrorTagEnum.UNREADABLE_FILE), () =>
                    Effect.sync(() => {
                        showErrorToast(t`Import failed`, t`Budgie can't read this file. Export the statement from your bank again and pick the new file.`);
                    })
                ),
                toastOnFailure(t`Import failed`)
            )
        );
    };

    return { isLoading, handleQuickImport };
};
