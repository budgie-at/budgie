import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { parseISO } from 'date-fns/parseISO';
import { Text, View } from 'react-native';

import { HeroFigure } from '../../../@generic/component/hero-figure/hero-figure';
import { TITLE_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/title-max-font-size-multiplier.constant';
import { useIsAmountProtected } from '../../../@generic/hook/use-is-amount-protected.hook';
import { useProtectedAmountLabel } from '../../../@generic/hook/use-protected-amount-label.hook';
import { useFormatDate } from '../../../i18n/hook/use-format-date.hook';
import { useFormatGainPercent } from '../../../i18n/hook/use-format-gain-percent.hook';
import { getMarketChangeSign } from '../../../market-data/utils/get-market-change-sign.util';
import { getMarketMoveClassName } from '../../../market-data/utils/get-market-move-class-name.util';
import { defaultInstrumentAtom } from '../../../settings/constants/settings-atoms.constant';
import { WealthSelector } from '../../selector/wealth.selector';

import type { NetWorthPointInterface } from '@budgie/market';

interface Props {
    readonly point: Pick<NetWorthPointInterface, 'day' | 'value' | 'isEstimated'>;
    readonly baseValue: number;
    readonly rangeLabel: string;
    readonly latestDay: string;
}

export const WealthHero = ({ point, baseValue, rangeLabel, latestDay }: Props) => {
    const { t } = useLingui();
    const { formatMonthAndDayAndOptionalYear } = useFormatDate();
    const { symbol } = useAtomValue(defaultInstrumentAtom);
    const formatAmount = useProtectedAmountLabel();
    const formatPercent = useFormatGainPercent();
    const isAmountProtected = useIsAmountProtected();

    const change = point.value - baseValue;
    const hasBase = baseValue !== 0;
    const share = hasBase ? change / Math.abs(baseValue) : 0;
    const changeClassName = isAmountProtected ? 'text-secondary-foreground' : getMarketMoveClassName(hasBase ? share : Math.sign(change));
    const periodLabel = point.day === latestDay ? rangeLabel : formatMonthAndDayAndOptionalYear(parseISO(point.day));
    const suffixLabel = point.isEstimated ? `${periodLabel} · ${t`Estimated`}` : periodLabel;
    const percentLabel = hasBase ? ` (${getMarketChangeSign(share)}${formatPercent(share)})` : '';
    const changeLabel = `${getMarketChangeSign(change)}${formatAmount(Math.abs(change), symbol)}${percentLabel} `;

    return (
        <View className="gap-y-xs">
            <HeroFigure
                amount={point.value}
                currencySymbol={symbol}
                variant="primary"
                approximate={point.isEstimated}
                testID={WealthSelector.Value}
            />
            <Text
                className="text-secondary-foreground text-[15px] leading-[20px] font-semibold tabular-nums"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
                maxFontSizeMultiplier={TITLE_MAX_FONT_SIZE_MULTIPLIER}
                testID={WealthSelector.Change}
            >
                <Text className={changeClassName}>{changeLabel}</Text>
                {suffixLabel}
            </Text>
        </View>
    );
};
