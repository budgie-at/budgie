import { CategorizeInboxLabelKindEnum, CategorizeInboxService } from '@budgie/categorization';
import { TagSourceEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { NotificationFeedbackType } from 'expo-haptics';

import { emptyFn, isNotEmptyArray } from '@rnw-community/shared';

import { useVibration } from '../../@generic/hook/use-vibration.hook';
import { toCategorizeInboxTransactionIds } from '../utils/to-categorize-inbox-transaction-ids.util';

import type { CategorizeInboxLastWriteInterface } from '../interface/categorize-inbox-last-write.interface';
import type { CategorizeInboxStrategyInterface } from '../interface/categorize-inbox-strategy.interface';
import type { CategorizeInboxVisibilityInterface } from '../interface/categorize-inbox-visibility.interface';
import type { CategorizeInboxEnqueueWriteType } from '../type/categorize-inbox-enqueue-write.type';
import type {
    CategorizeInboxAssignmentInterface,
    CategorizeInboxClusterInterface,
    CategorizeInboxRowInterface
} from '@budgie/categorization';
import type { Dispatch, SetStateAction } from 'react';

const runUndoLastWrite = (labelKind: CategorizeInboxStrategyInterface['labelKind'], write: CategorizeInboxLastWriteInterface) =>
    Effect.gen(function* () {
        const categorizeInboxService = yield* CategorizeInboxService;

        if (isNotEmptyArray(write.followUpAssignments)) {
            yield* categorizeInboxService.undo(CategorizeInboxLabelKindEnum.TAG, write.followUpAssignments);
        }

        yield* categorizeInboxService.undo(labelKind, write.assignments);
    });

const runAssignUserTags = (
    assignments: CategorizeInboxAssignmentInterface[],
    onAssigned: (followUpAssignments: CategorizeInboxAssignmentInterface[]) => void
) =>
    Effect.gen(function* () {
        const categorizeInboxService = yield* CategorizeInboxService;
        const assigned = yield* categorizeInboxService.assign(CategorizeInboxLabelKindEnum.TAG, assignments, TagSourceEnum.USER);

        onAssigned(assigned);
    });

export const useCategorizeInboxLastWrite = (
    strategy: CategorizeInboxStrategyInterface,
    visibility: Pick<CategorizeInboxVisibilityInterface, 'showTransactions'>,
    enqueueWrite: CategorizeInboxEnqueueWriteType,
    setLastWrite: Dispatch<SetStateAction<CategorizeInboxLastWriteInterface | null>>
) => {
    const { t } = useLingui();
    const [hapticNotification] = useVibration();

    const undo = (write: CategorizeInboxLastWriteInterface): void => {
        setLastWrite(null);
        visibility.showTransactions(toCategorizeInboxTransactionIds(write.assignments));
        enqueueWrite(
            runUndoLastWrite(strategy.labelKind, write),
            () => void setLastWrite(previous => previous ?? write),
            strategy.writeFailed
        );
    };

    const applyFollowUp = (write: CategorizeInboxLastWriteInterface): void => {
        strategy.pickFollowUpTagIds?.(write.assignments[0], tagIds => {
            if (isNotEmptyArray(tagIds)) {
                enqueueWrite(
                    runAssignUserTags(
                        tagIds.map(labelId => ({ ...write.assignments[0], labelId })),
                        followUpAssignments => {
                            setLastWrite(previous => (previous === write ? { ...write, followUpAssignments } : previous));
                            hapticNotification(NotificationFeedbackType.Success);
                        }
                    ),
                    emptyFn,
                    t`Could not tag transactions`
                );
            }
        });
    };

    const addClusterTags = (cluster: CategorizeInboxClusterInterface, rows: CategorizeInboxRowInterface[]): void => {
        strategy.pickFollowUpTagIds?.({ displayTitle: cluster.displayTitle, rows }, tagIds => {
            if (isNotEmptyArray(tagIds) && isNotEmptyArray(rows)) {
                enqueueWrite(
                    runAssignUserTags(
                        tagIds.map(labelId => ({ ...cluster, rows, labelId })),
                        () => void hapticNotification(NotificationFeedbackType.Success)
                    ),
                    emptyFn,
                    t`Could not tag transactions`
                );
            }
        });
    };

    return { undo, applyFollowUp, addClusterTags };
};
