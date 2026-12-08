import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { parseISO } from 'date-fns/parseISO';
import { View } from 'react-native';

import { isNotEmptyString } from '@rnw-community/shared';

import { GroupedListSectionTitle } from '../../../@generic/component/grouped-list-section-title/grouped-list-section-title';
import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/footnote-max-font-size-multiplier.constant';
import { useDisplayFormatDigits } from '../../../i18n/hook/use-display-format-digits.hook';
import { useFormatDate } from '../../../i18n/hook/use-format-date.hook';
import { CurrencyMarketPositionRow } from '../../../market-data/component/currency-market-position-row/currency-market-position-row';
import { defaultInstrumentAtom } from '../../../settings/constants/settings-atoms.constant';
import { WealthSelector } from '../../selector/wealth.selector';

import type { NetWorthPointInterface } from '@budgie/market';
import type { ReactNode } from 'react';

interface Props {
    readonly point: Pick<NetWorthPointInterface, 'day' | 'assets' | 'liabilities' | 'isEstimated'>;
    readonly latestDay: string;
    readonly footer: ReactNode;
}

const VALUE_CLASSNAME = 'text-primary font-semibold';

export const WealthSplit = ({ point, latestDay, footer }: Props) => {
    const { t } = useLingui();
    const { symbol } = useAtomValue(defaultInstrumentAtom);
    const formatAmount = useDisplayFormatDigits();
    const { formatMonthAndDayAndOptionalYear } = useFormatDate();

    const isPastDay = isNotEmptyString(point.day) && point.day !== latestDay;
    const dayLabel = isPastDay ? formatMonthAndDayAndOptionalYear(parseISO(point.day)).replaceAll(' ', '\u00A0') : t`Today`;
    const title = point.isEstimated ? `${dayLabel} · ${t`Estimated`}` : dayLabel;
    const accessibilityStatus = point.isEstimated ? t`estimated` : null;
    const assetsLabel = formatAmount(point.assets, symbol);
    const liabilitiesLabel = formatAmount(Math.abs(point.liabilities), symbol);

    return (
        <View>
            <GroupedListSectionTitle title={title} numberOfLines={1} maxFontSizeMultiplier={FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER} />
            <GroupedListSection footer={footer}>
                <CurrencyMarketPositionRow
                    label={t`Assets`}
                    value={assetsLabel}
                    valueClassName={VALUE_CLASSNAME}
                    accessibilityStatus={accessibilityStatus}
                    testID={WealthSelector.Assets}
                />
                <CurrencyMarketPositionRow
                    label={t`Liabilities`}
                    value={liabilitiesLabel}
                    valueClassName={VALUE_CLASSNAME}
                    accessibilityStatus={accessibilityStatus}
                    testID={WealthSelector.Liabilities}
                />
            </GroupedListSection>
        </View>
    );
};
