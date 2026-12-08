import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';

import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { useDisplayFormatDigits } from '../../../i18n/hook/use-display-format-digits.hook';
import { CurrencyMarketPositionRow } from '../../../market-data/component/currency-market-position-row/currency-market-position-row';
import { defaultInstrumentAtom } from '../../../settings/constants/settings-atoms.constant';
import { WealthSelector } from '../../selector/wealth.selector';

import type { NetWorthPointInterface } from '@budgie/market';

interface Props {
    readonly point: Pick<NetWorthPointInterface, 'assets' | 'liabilities'>;
}

const VALUE_CLASSNAME = 'text-primary';

export const WealthSplit = ({ point }: Props) => {
    const { t } = useLingui();
    const { symbol } = useAtomValue(defaultInstrumentAtom);
    const formatAmount = useDisplayFormatDigits();

    const assetsLabel = formatAmount(point.assets, symbol);
    const liabilitiesLabel = formatAmount(Math.abs(point.liabilities), symbol);

    return (
        <GroupedListSection>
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
