import { AtmCashMoveService } from '@budgie/sync';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { NotificationFeedbackType } from 'expo-haptics';
import { useState } from 'react';

import { isNotEmptyArray } from '@rnw-community/shared';

import { useVibration } from '../../@generic/hook/use-vibration.hook';

import type { CategorizeInboxLastWriteInterface } from '../interface/categorize-inbox-last-write.interface';
import type { CategorizeInboxMoveToCashInterface } from '../interface/categorize-inbox-move-to-cash.interface';
import type { CategorizeInboxVisibilityInterface } from '../interface/categorize-inbox-visibility.interface';
import type { CategorizeInboxEnqueueWriteType } from '../type/categorize-inbox-enqueue-write.type';

const runMoveToCash = (transactionIds: number[], onMoved: (movedTransactionIds: number[]) => void) =>
    Effect.gen(function* () {
        const atmCashMoveService = yield* AtmCashMoveService;
        const movedTransactionIds = yield* atmCashMoveService.moveToCash(transactionIds);

        if (isNotEmptyArray(movedTransactionIds)) {
            onMoved(movedTransactionIds);
        }
    });

export const useCategorizeInboxMoveToCash = (
    visibility: Pick<CategorizeInboxVisibilityInterface, 'hideTransactions' | 'showTransactions'>,
    enqueueWrite: CategorizeInboxEnqueueWriteType,
    setLastWrite: (lastWrite: CategorizeInboxLastWriteInterface | null) => void
): CategorizeInboxMoveToCashInterface => {
    const { t } = useLingui();
    const [hapticNotification] = useVibration();
    const [movedToCashTransactionIds, setMovedToCashTransactionIds] = useState<number[]>([]);

    const moveToCash = (transactionIds: number[]): void => {
        visibility.hideTransactions(transactionIds);
        enqueueWrite(
            runMoveToCash(transactionIds, movedTransactionIds => {
                setLastWrite(null);
                setMovedToCashTransactionIds(movedTransactionIds);
                hapticNotification(NotificationFeedbackType.Success);
            }),
            () => void visibility.showTransactions(transactionIds),
            t`Could not move withdrawals to cash`
        );
    };

    const undoMoveToCash = (transactionIds: number[]): void => {
        setMovedToCashTransactionIds([]);
        visibility.showTransactions(transactionIds);
        enqueueWrite(
            Effect.flatMap(AtmCashMoveService, atmCashMoveService => atmCashMoveService.undoMoveToCash(transactionIds)),
            () => void setMovedToCashTransactionIds(previous => (isNotEmptyArray(previous) ? previous : transactionIds)),
            t`Could not undo the move to cash`
        );
    };

    return {
        movedToCashTransactionIds,
        moveToCash,
        undoMoveToCash,
        resetMovedToCash: () => void setMovedToCashTransactionIds([])
    };
};
