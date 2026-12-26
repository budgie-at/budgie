import { useEffect, useRef } from 'react';

import { isDefined } from '@rnw-community/shared';

import { useReducedMotion } from '../../@generic/hook/use-reduced-motion.hook';
import { YieldListItemKindEnum } from '../enum/yield-list-item-kind.enum';

import type { YieldListItemType } from '../type/yield-list-item.type';
import type { LegendListRef } from '@legendapp/list/react-native';

export const useYieldListScroll = (items: readonly YieldListItemType[], scopeId: string | null, headerHeight: number) => {
    const listRef = useRef<LegendListRef>(null);
    const previousScopeRef = useRef(scopeId);
    const returnOffsetRef = useRef(0);
    const isReducedMotion = useReducedMotion();

    const handlePayoutsScroll = () => {
        if (!items.some(item => item.kind === YieldListItemKindEnum.PAYOUT)) {
            return;
        }

        void listRef.current?.scrollToIndex({ index: 0, viewPosition: 0, viewOffset: headerHeight, animated: !isReducedMotion });
    };

    useEffect(() => {
        const previousScope = previousScopeRef.current;

        if (previousScope === scopeId) {
            return;
        }

        if (!isDefined(previousScope)) {
            returnOffsetRef.current = listRef.current?.getState().scroll ?? 0;
        }

        previousScopeRef.current = scopeId;
        void listRef.current?.scrollToOffset({ offset: isDefined(scopeId) ? 0 : returnOffsetRef.current, animated: false });
    }, [scopeId]);

    return { listRef, handlePayoutsScroll };
};
