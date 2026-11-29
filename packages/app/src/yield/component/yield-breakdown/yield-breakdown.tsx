import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { use } from 'react';
import { View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { useIsLargeText } from '../../../@generic/hook/use-is-large-text.hook';
import { useLiveAtomValue } from '../../../@generic/hook/use-live-atom-value.hook';
import { cn } from '../../../@generic/utils/cn.util';
import { yieldSummaryFamily } from '../../constant/yield-summary-family-atom.constant';
import { YieldScreenContext } from '../../context/yield-screen.context';
import { YieldBreakdownCryptoToday } from '../yield-breakdown-crypto-today/yield-breakdown-crypto-today';
import { YieldBreakdownVsRate } from '../yield-breakdown-vs-rate/yield-breakdown-vs-rate';

const CENTS = 100;

export const YieldBreakdown = () => {
    const isLargeText = useIsLargeText();
    const { screenKey } = use(YieldScreenContext);
    const summary = AsyncResult.getOrElse(useLiveAtomValue(yieldSummaryFamily(screenKey.key)), () => null);

    if (!isDefined(summary)) {
        return null;
    }

    const { cryptoRewardsToday, vsRate } = summary;
    const cells = [
        isDefined(cryptoRewardsToday) &&
        Math.round(cryptoRewardsToday.value * CENTS) !== Math.round(cryptoRewardsToday.arrivalValue * CENTS) ? (
            <YieldBreakdownCryptoToday key="crypto-today" rewards={cryptoRewardsToday} />
        ) : null,
        isDefined(vsRate) ? <YieldBreakdownVsRate key="vs-rate" vsRate={vsRate} /> : null
    ].filter(isDefined);
    const lastCellIndex = cells.length % 2 === 1 ? cells.length - 1 : -1;
    const cellClassNames = cells.map((_, index) => cn('pb-md', isLargeText || index === lastCellIndex ? 'w-full' : 'w-1/2'));

    return (
        <View className="flex-row flex-wrap">
            {cells.map((cell, index) => (
                <View key={cell.key} className={cellClassNames[index]}>
                    {cell}
                </View>
            ))}
        </View>
    );
};
