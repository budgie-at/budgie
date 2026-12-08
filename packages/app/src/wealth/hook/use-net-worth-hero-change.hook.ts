import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { parseISO } from 'date-fns/parseISO';

import { isDefined } from '@rnw-community/shared';

import { PROTECTED_HERO_PLACEHOLDER } from '../../@generic/constant/protected-hero-placeholder.constant';
import { useIsAmountProtected } from '../../@generic/hook/use-is-amount-protected.hook';
import { useDisplayFormatDigits } from '../../i18n/hook/use-display-format-digits.hook';
import { useFormatDate } from '../../i18n/hook/use-format-date.hook';
import { getMarketChangeSign } from '../../market-data/utils/get-market-change-sign.util';
import { getMarketMoveClassName } from '../../market-data/utils/get-market-move-class-name.util';
import { defaultInstrumentAtom } from '../../settings/constants/settings-atoms.constant';

import type { NetWorthPointInterface } from '@budgie/market';

export const useNetWorthHeroChange = (
    latestPoint: Pick<NetWorthPointInterface, 'day' | 'value' | 'isEstimated'>,
    scrubbedPoint: Pick<NetWorthPointInterface, 'day' | 'value' | 'isEstimated'> | null,
    basePoint: Pick<NetWorthPointInterface, 'day' | 'value' | 'isEstimated'> | null,
    periodLabel: string
) => {
    const { t } = useLingui();
    const { symbol } = useAtomValue(defaultInstrumentAtom);
    const formatAmount = useDisplayFormatDigits();
    const isAmountProtected = useIsAmountProtected();
    const { formatMonthAndDayAndOptionalYear } = useFormatDate();

    const point = scrubbedPoint ?? latestPoint;
    const baseValue = basePoint?.value ?? point.value;
    const change = point.value - baseValue;
    const share = baseValue === 0 ? Math.sign(change) : change / Math.abs(baseValue);
    const amountLabel = isAmountProtected
        ? PROTECTED_HERO_PLACEHOLDER
        : `${getMarketChangeSign(change)}${formatAmount(Math.abs(change), symbol)}`;
    const day = isDefined(basePoint) ? formatMonthAndDayAndOptionalYear(parseISO(basePoint.day)).replaceAll(' ', '\u00A0') : '';
    const rangeSuffix = basePoint?.isEstimated === true ? ` · ${t`Estimated`} · ${periodLabel}` : ` ${periodLabel}`;
    const changeSuffix = isDefined(scrubbedPoint) ? ` ${t`since ${day}`}` : rangeSuffix;
    const isBaseDay = point.day === basePoint?.day;

    return {
        changeLabel: isBaseDay ? '' : amountLabel,
        changeClassName: getMarketMoveClassName(isAmountProtected ? 0 : share),
        changeSuffix: isBaseDay ? '' : changeSuffix
    };
};
