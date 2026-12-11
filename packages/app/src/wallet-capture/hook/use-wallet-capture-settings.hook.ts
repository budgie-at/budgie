import {
    AccountEntityTable,
    AccountRepository,
    InstrumentEntityTable,
    InstrumentRepository,
    TransactionEntityTable,
    TransactionEntryEntityTable
} from '@budgie/contracts';
import { useAtomRefresh } from '@effect/atom-react/Hooks';
import { i18n } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { NotificationFeedbackType } from 'expo-haptics';
import { useCallback, useState } from 'react';

import { getErrorMessage, isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { useVibration } from '../../@generic/hook/use-vibration.hook';
import { appAtomRuntime, appRuntime } from '../../@generic/runtime/app.runtime';
import { confirmAlert } from '../../@generic/utils/confirm-alert/confirm-alert.util';
import { databaseQueryAtom } from '../../@generic/utils/database-query-atom.util';
import { SiriCatalogService } from '../../siri/service/siri-catalog.service';
import { WalletCaptureReactivityKeyEnum } from '../enum/wallet-capture-reactivity-key.enum';
import { WalletCaptureImportService } from '../service/wallet-capture-import.service';

import type { AppServices } from '../../@generic/runtime/app.runtime';

const walletCaptureSettingsAtom = appAtomRuntime.factory.withReactivity([WalletCaptureReactivityKeyEnum.CAPTURES])(
    databaseQueryAtom(
        [AccountEntityTable, InstrumentEntityTable, TransactionEntityTable, TransactionEntryEntityTable],
        Effect.gen(function* () {
            const captureImportService = yield* WalletCaptureImportService;
            const accountRepository = yield* AccountRepository;
            const instrumentRepository = yield* InstrumentRepository;
            const reviewItems = yield* captureImportService.getReviewItems();
            const accounts = yield* accountRepository.findByIds([
                ...new Set(reviewItems.map(item => item.capture.accountId).filter(isDefined))
            ]);
            const accountDetails = yield* Effect.forEach(accounts, account =>
                Effect.map(instrumentRepository.findById(account.instrumentId), instrument => ({ account, instrument }))
            );

            return { reviewItems, accountDetails };
        })
    )
);

const confirmDismissWalletCapture = (captureId: string, onConfirmed: (captureId: string) => void) =>
    Effect.gen(function* () {
        const confirmed = yield* confirmAlert({
            title: i18n._(msg`Dismiss Wallet capture?`),
            message: i18n._(msg`This removes the pending capture without creating a transaction.`),
            confirmText: i18n._(msg`Dismiss`),
            cancelText: i18n._(msg`Cancel`),
            isDestructive: true
        });

        if (confirmed) {
            onConfirmed(captureId);
        }
    });

export const useWalletCaptureSettings = () => {
    const result = useLiveAtomValue(walletCaptureSettingsAtom);
    const refreshAtom = useAtomRefresh(walletCaptureSettingsAtom);
    const [hapticNotification] = useVibration();
    const [mutationError, setMutationError] = useState<string | null>(null);
    const [mutatingCaptureIds, setMutatingCaptureIds] = useState<Record<string, boolean>>({});
    const reviewItems = AsyncResult.isSuccess(result) ? result.value.reviewItems : [];
    const accountDetails = AsyncResult.isSuccess(result) ? result.value.accountDetails : [];

    const refresh = useCallback(() => {
        appRuntime.runFork(
            Effect.flatMap(SiriCatalogService, service => service.refreshWalletAccounts()).pipe(
                Effect.tapCause(Effect.logError),
                Effect.matchCause({
                    onFailure: cause => void setMutationError(cause.pipe(Cause.squash, getErrorMessage)),
                    onSuccess: refreshAtom
                })
            )
        );
    }, [refreshAtom]);

    const runCaptureMutation = (captureId: string, mutation: Effect.Effect<unknown, Cause.YieldableError, AppServices>) => {
        setMutatingCaptureIds(previous => ({ ...previous, [captureId]: true }));
        setMutationError(null);
        appRuntime.runFork(
            mutation.pipe(
                Effect.tapCause(Effect.logError),
                Effect.matchCause({
                    onFailure: cause => {
                        hapticNotification(NotificationFeedbackType.Error);
                        setMutationError(cause.pipe(Cause.squash, getErrorMessage));
                    },
                    onSuccess: refreshAtom
                }),
                Effect.ensuring(Effect.sync(() => void setMutatingCaptureIds(previous => ({ ...previous, [captureId]: false }))))
            )
        );
    };

    const importCapture = (captureId: string) =>
        void runCaptureMutation(
            captureId,
            Effect.flatMap(WalletCaptureImportService, service => service.forceImport(captureId))
        );

    const dismissCapture = (captureId: string) => {
        appRuntime.runFork(
            confirmDismissWalletCapture(
                captureId,
                confirmedCaptureId =>
                    void runCaptureMutation(
                        confirmedCaptureId,
                        Effect.flatMap(WalletCaptureImportService, service => service.dismiss(confirmedCaptureId))
                    )
            )
        );
    };

    const getAccountTitle = (accountId: number | null, fallback: string) =>
        accountDetails.find(detail => detail.account.id === accountId)?.account.title ?? fallback;
    const getAccountInstrumentSymbol = (accountId: number | null, fallback: string) =>
        accountDetails.find(detail => detail.account.id === accountId)?.instrument?.symbol ?? fallback;

    return {
        reviewItems,
        isLoading: result.waiting,
        errorMessage: mutationError ?? (AsyncResult.isFailure(result) ? result.cause.pipe(Cause.squash, getErrorMessage) : null),
        mutatingCaptureIds,
        hasReviewItems: isNotEmptyArray(reviewItems),
        refresh,
        importCapture,
        dismissCapture,
        getAccountTitle,
        getAccountInstrumentSymbol
    };
};
