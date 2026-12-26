import * as Equal from 'effect/Equal';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { useState } from 'react';

import { isDefined } from '@rnw-community/shared';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { yieldSummaryFamily } from '../constant/yield-summary-family-atom.constant';
import { isYieldQueryKeyEqual } from '../utils/is-yield-query-key-equal.util';

import type { YieldScreenKeyInterface } from '../interface/yield-screen-key.interface';

export const useYieldHeldSummary = (requested: YieldScreenKeyInterface) => {
    const [settled, setSettled] = useState(requested);
    const latestSummary = AsyncResult.getOrElse(useLiveAtomValue(yieldSummaryFamily(requested.key)), () => null);

    const isPending = isDefined(latestSummary) && !isYieldQueryKeyEqual(latestSummary.key, requested.key);
    const screenKey = isPending ? settled : requested;

    if (!Equal.equals(settled, screenKey)) {
        setSettled(screenKey);
    }

    return {
        screenKey,
        summary: isDefined(latestSummary) && isYieldQueryKeyEqual(latestSummary.key, screenKey.key) ? latestSummary : null
    };
};
