import { useLingui } from '@lingui/react/macro';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { use } from 'react';
import { Text, View } from 'react-native';

import { isDefined, isNotEmptyString, isPositiveNumber } from '@rnw-community/shared';

import { useLiveAtomValue } from '../../../@generic/hook/use-live-atom-value.hook';
import { yieldPriceJobsFamily } from '../../constant/yield-price-jobs-family-atom.constant';
import { yieldSummaryFamily } from '../../constant/yield-summary-family-atom.constant';
import { YieldScreenContext } from '../../context/yield-screen.context';
import { useYieldAmountLabel } from '../../hook/use-yield-amount-label.hook';
import { PassiveIncomeSelector } from '../../selector/passive-income.selector';
import { YieldLegendRetry } from '../yield-legend-retry/yield-legend-retry';

export const YieldLegendFootnote = () => {
    const { t } = useLingui();
    const { screenKey, symbol } = use(YieldScreenContext);
    const result = useLiveAtomValue(yieldSummaryFamily(screenKey.key));
    const formatAmount = useYieldAmountLabel();

    const summary = AsyncResult.getOrElse(result, () => null);
    const isUpdatingPrices = AsyncResult.getOrElse(useLiveAtomValue(yieldPriceJobsFamily(summary?.instrumentIds ?? [])), () => false);

    const isFailure = AsyncResult.isFailure(result);

    const [tax, net] = [summary?.tax ?? 0, summary?.net ?? 0].map(amount => formatAmount(amount, symbol));
    const taxPart = isPositiveNumber(summary?.tax) ? t`Tax withheld ${tax} · ${net} after tax` : '';
    const estimatePart = (summary?.buckets ?? []).some(bucket => Object.values(bucket.estimatedAmounts).some(isPositiveNumber))
        ? t`≈ includes estimates`
        : '';
    const details = [taxPart, estimatePart].filter(isNotEmptyString).join(' · ');

    if (!isFailure && (!isDefined(summary) || !summary.hasYield || (!isUpdatingPrices && !isNotEmptyString(details)))) {
        return null;
    }

    return (
        <View className="h-[20px] justify-center" testID={PassiveIncomeSelector.Footnote} accessibilityLiveRegion="polite">
            {isFailure ? (
                <YieldLegendRetry />
            ) : (
                <Text numberOfLines={1} className="text-xs text-secondary-foreground">
                    {isUpdatingPrices ? t`Updating prices…` : details}
                </Text>
            )}
        </View>
    );
};
