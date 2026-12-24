import { useEffect, useEffectEvent, useRef } from 'react';

import { isDefined } from '@rnw-community/shared';

import type { LegendListPositionSourceInterface } from '../../@generic/interface/legend-list-position-source.interface';
import type { TransactionsByDaySectionInterface } from '../interface/transactions-by-day-section.interface';
import type { SharedValue } from 'react-native-reanimated';

export const useTransactionListHeaderOffsets = (
    sections: readonly TransactionsByDaySectionInterface[],
    headerIndices: readonly number[],
    headerOffsets: SharedValue<number[]> | undefined
) => {
    const listRef = useRef<LegendListPositionSourceInterface | null>(null);
    const lastTargetRef = useRef<SharedValue<number[]> | null>(null);
    const lastOffsetsRef = useRef<readonly number[] | null>(null);

    const handleListRef = (list: LegendListPositionSourceInterface | null) => {
        listRef.current = list;
    };

    const publishHeaderOffsets = () => {
        if (!isDefined(headerOffsets)) {
            return;
        }

        const state = listRef.current?.getState();

        if (!isDefined(state)) {
            return;
        }

        const previousOffsets = lastOffsetsRef.current;

        if (
            lastTargetRef.current === headerOffsets &&
            isDefined(previousOffsets) &&
            previousOffsets.length === headerIndices.length &&
            headerIndices.every((index, position) => state.positionAtIndex(index) === previousOffsets[position])
        ) {
            return;
        }

        const nextOffsets = headerIndices.map(index => state.positionAtIndex(index));

        lastTargetRef.current = headerOffsets;
        lastOffsetsRef.current = nextOffsets;
        headerOffsets.set(nextOffsets);
    };

    const handleSectionsChange = useEffectEvent(publishHeaderOffsets);

    useEffect(() => void handleSectionsChange(), [sections]);

    return { handleListRef, publishHeaderOffsets };
};
