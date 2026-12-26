import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import type { YieldSummaryInterface } from '@budgie/market';

export const isYieldAwaitingFirstPayout = ({
    positions,
    payoutCount,
    firstYieldDay
}: Pick<YieldSummaryInterface, 'positions' | 'payoutCount' | 'firstYieldDay'>): boolean =>
    payoutCount === 0 && !isDefined(firstYieldDay) && positions.length === 1 && isPositiveNumber(positions[0].accruing);
