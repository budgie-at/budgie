import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { parseISO } from 'date-fns/parseISO';

import { isNotEmptyString } from '@rnw-community/shared';

import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { useDisplayFormatDigits } from '../../../i18n/hook/use-display-format-digits.hook';
import { useFormatDate } from '../../../i18n/hook/use-format-date.hook';
import { CurrencyMarketPositionRow } from '../../../market-data/component/currency-market-position-row/currency-market-position-row';
import { defaultInstrumentAtom } from '../../../settings/constants/settings-atoms.constant';
import { WealthSelector } from '../../selector/wealth.selector';

import type { NetWorthPointInterface } from '@budgie/market';
import type { ReactNode } from 'react';

interface Props {
    readonly point: Pick<NetWorthPointInterface, 'day' | 'assets' | 'liabilities'>;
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
    const title = isPastDay ? formatMonthAndDayAndOptionalYear(parseISO(point.day)) : t`Today`;
    const assetsLabel = formatAmount(point.assets, symbol);
    const liabilitiesLabel = formatAmount(Math.abs(point.liabilities), symbol);

    return (
        <GroupedListSection title={title} footer={footer}>
            <CurrencyMarketPositionRow
                label={t`Assets`}
                value={assetsLabel}
                valueClassName={VALUE_CLASSNAME}
                testID={WealthSelector.Assets}
            />
            <CurrencyMarketPositionRow
                label={t`Liabilities`}
                value={liabilitiesLabel}
                valueClassName={VALUE_CLASSNAME}
                testID={WealthSelector.Liabilities}
            />
        </GroupedListSection>
    );
};
