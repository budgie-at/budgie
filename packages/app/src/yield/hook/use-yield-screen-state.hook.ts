import { YieldRangeEnum } from '@budgie/market';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useState } from 'react';

import { isDefined } from '@rnw-community/shared';

import { resolveSmallAmountDecimalPlaces } from '../../i18n/utils/resolve-small-amount-decimal-places.util';
import { defaultInstrumentAtom } from '../../settings/constants/settings-atoms.constant';
import { YieldChartModeEnum } from '../enum/yield-chart-mode.enum';
import { isYieldSummaryCompact } from '../utils/is-yield-summary-compact.util';

import { useYieldDateLabels } from './use-yield-date-labels.hook';
import { useYieldHeldSummary } from './use-yield-held-summary.hook';

import type { YieldScreenKeyInterface } from '../interface/yield-screen-key.interface';
import type { YieldScreenStateInterface } from '../interface/yield-screen-state.interface';

export const useYieldScreenState = (requested: YieldScreenKeyInterface): YieldScreenStateInterface => {
    const [mode, setModeState] = useState(YieldChartModeEnum.BARS);
    const [selection, setSelection] = useState<number | null>(null);
    const [touchedTarget, setTouchedTarget] = useState<string | null>(null);
    const { screenKey, summary } = useYieldHeldSummary(requested);
    const { formatRangeCaption } = useYieldDateLabels();
    const { symbol: baseSymbol } = useAtomValue(defaultInstrumentAtom);

    const { focusDay, period } = screenKey;
    const linkTarget = [focusDay, period?.fromDay, period?.toDay, screenKey.scopeId].join('|');
    const isTouched = touchedTarget === linkTarget;

    const selectIndex = (index: number | null) => {
        setTouchedTarget(linkTarget);
        setSelection(index);
    };
    const setMode = (nextMode: YieldChartModeEnum) => {
        selectIndex(null);
        setModeState(nextMode);
    };

    const focusIndex = isDefined(focusDay)
        ? (summary?.buckets.findIndex(bucket => bucket.start <= focusDay && focusDay <= bucket.end) ?? -1)
        : -1;
    const interactiveIndex = isTouched ? selection : focusIndex;

    return {
        screen: {
            screenKey,
            requestedKey: requested.key,
            mode,
            rangeCaption: isDefined(summary)
                ? formatRangeCaption(
                      screenKey.key.range,
                      (screenKey.key.range === YieldRangeEnum.ALL ? summary.firstYieldDay : null) ?? summary.windowStart
                  )
                : '',
            decimalPlaces: resolveSmallAmountDecimalPlaces(summary?.earned.value),
            symbol: summary?.displayInstrument?.symbol ?? baseSymbol,
            setMode
        },
        selection: {
            selectedIndex: isYieldSummaryCompact(summary) || interactiveIndex === -1 ? null : interactiveIndex,
            isPeriodCaption: !isTouched && isDefined(period),
            selectIndex,
            cancelScrub: () => void selectIndex(null)
        }
    };
};
