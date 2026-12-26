import { use } from 'react';

import { isDefined } from '@rnw-community/shared';

import { YieldScreenContext } from '../context/yield-screen.context';

import { useYieldSettledSummary } from './use-yield-settled-summary.hook';

import type { YieldPositionSummaryInterface } from '@budgie/market';

export const useYieldScopePosition = (): YieldPositionSummaryInterface | null => {
    const { screenKey } = use(YieldScreenContext);
    const summary = useYieldSettledSummary();

    const { positionAccountId } = screenKey.key;

    return isDefined(positionAccountId)
        ? (summary?.positions.find(position => position.accountId === positionAccountId) ?? null)
        : (summary?.positions.at(0) ?? null);
};
