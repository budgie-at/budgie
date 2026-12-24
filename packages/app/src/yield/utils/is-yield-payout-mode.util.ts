import { isDefined } from '@rnw-community/shared';

import type { YieldQueryKeyInterface } from '@budgie/market';

export const isYieldPayoutMode = (key: Pick<YieldQueryKeyInterface, 'positionAccountId' | 'instrumentId' | 'group'>) =>
    isDefined(key.positionAccountId) || isDefined(key.instrumentId) || isDefined(key.group);
