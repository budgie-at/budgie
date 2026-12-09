import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { parseISO } from 'date-fns/parseISO';
import { View } from 'react-native';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { GroupedListSectionTitle } from '../../../@generic/component/grouped-list-section-title/grouped-list-section-title';
import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { MISSING_VALUE_LABEL } from '../../../@generic/constant/missing-value-label.constant';
import { ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/row-primary-max-font-size-multiplier.constant';
import { useDisplayFormatDigits } from '../../../i18n/hook/use-display-format-digits.hook';
import { useFormatDate } from '../../../i18n/hook/use-format-date.hook';
import { CurrencyMarketPositionRow } from '../../../market-data/component/currency-market-position-row/currency-market-position-row';
import { defaultInstrumentAtom } from '../../../settings/constants/settings-atoms.constant';
import { WealthSelector } from '../../selector/wealth.selector';

import type { NetWorthPointInterface } from '@budgie/market';

interface Props {
    readonly point: Pick<NetWorthPointInterface, 'day' | 'assets' | 'liabilities' | 'isEstimated'> | null;
    readonly latestDay: string;
}

const VALUE_CLASSNAME = 'text-primary font-semibold';
const MUTED_VALUE_CLASSNAME = 'text-secondary-foreground font-semibold';

export const WealthSplit = ({ point, latestDay }: Props) => {
    const { t } = useLingui();
    const { symbol } = useAtomValue(defaultInstrumentAtom);
    const formatAmount = useDisplayFormatDigits();
    const { formatMonthAndDayAndOptionalYear } = useFormatDate();

    const isEstimated = point?.isEstimated ?? false;
    const isPastDay = isDefined(point) && isNotEmptyString(point.day) && point.day !== latestDay;
    const dayLabel = isPastDay ? formatMonthAndDayAndOptionalYear(parseISO(point.day)).replaceAll(' ', '\u00A0') : t`Today`;
    const title = isEstimated ? `${dayLabel} · ${t`Estimated`}` : dayLabel;
    const estimatedStatus = isEstimated ? t`estimated` : null;
    const accessibilityStatus = isDefined(point) ? estimatedStatus : t`Unavailable`;
    const assetsLabel = isDefined(point) ? formatAmount(point.assets, symbol) : MISSING_VALUE_LABEL;
    const valueClassName = isDefined(point) && isNotEmptyString(point.day) ? VALUE_CLASSNAME : MUTED_VALUE_CLASSNAME;
    const liabilitiesLabel = isDefined(point) ? formatAmount(Math.abs(point.liabilities), symbol) : MISSING_VALUE_LABEL;

    return (
        <View>
            <GroupedListSectionTitle title={title} numberOfLines={1} maxFontSizeMultiplier={ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER} />
            <GroupedListSection>
                <CurrencyMarketPositionRow
                    label={t`Assets`}
                    value={assetsLabel}
                    valueClassName={valueClassName}
                    accessibilityStatus={accessibilityStatus}
                    maxFontSizeMultiplier={ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER}
                    testID={WealthSelector.Assets}
                />
                <CurrencyMarketPositionRow
                    label={t`Liabilities`}
                    value={liabilitiesLabel}
                    valueClassName={valueClassName}
                    accessibilityStatus={accessibilityStatus}
                    maxFontSizeMultiplier={ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER}
                    testID={WealthSelector.Liabilities}
                />
            </GroupedListSection>
        </View>
    );
};
