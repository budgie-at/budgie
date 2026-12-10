import { useEffect, useEffectEvent, useRef } from 'react';

import { isDefined } from '@rnw-community/shared';

import { areNumberArraysEqual } from '../../@generic/utils/are-number-arrays-equal.util';

import type { LegendListPositionSourceInterface } from '../../@generic/interface/legend-list-position-source.interface';
import type { TransactionsByDaySectionInterface } from '../interface/transactions-by-day-section.interface';
import type { SharedValue } from 'react-native-reanimated';

export const useTransactionListHeaderOffsets = (
    sections: readonly TransactionsByDaySectionInterface[],
    headerIndices: readonly number[],
    headerOffsets: SharedValue<number[]> | undefined
) => {
    const listRef = useRef<LegendListPositionSourceInterface | null>(null);
    const lastPublishedRef = useRef<{
        readonly target: SharedValue<number[]>;
        readonly offsets: readonly number[];
    } | null>(null);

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

        const nextOffsets = headerIndices.map(index => state.positionAtIndex(index));
        const previous = lastPublishedRef.current;

        if (isDefined(previous) && previous.target === headerOffsets && areNumberArraysEqual(previous.offsets, nextOffsets)) {
            return;
        }

        lastPublishedRef.current = { target: headerOffsets, offsets: nextOffsets };
        headerOffsets.set(nextOffsets);
    };

    const handleSectionsChange = useEffectEvent(publishHeaderOffsets);

    useEffect(() => void handleSectionsChange(), [sections]);

    return { handleListRef, publishHeaderOffsets };
};
