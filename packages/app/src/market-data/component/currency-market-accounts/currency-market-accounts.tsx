import { ExternalSourceEnum, convertFromMicroUnits } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import * as Arr from 'effect/Array';
import * as Order from 'effect/Order';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { Suspense } from 'react';
import { View } from 'react-native';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { BankLogo } from '../../../@generic/component/bank-logo/bank-logo';
import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { LazyCryptoCurrencyIcon } from '../../../@generic/component/lazy-crypto-currency-icon/lazy-crypto-currency-icon';
import { useLiveAtomValue } from '../../../@generic/hook/use-live-atom-value.hook';
import { homeAccountRowsAtom } from '../../../account/query/use-home-page-data.query';
import { useUnitValuationRateQuery } from '../../../exchange-rate/query/use-unit-valuation-rate.query';
import { useDisplayFormatDigits } from '../../../i18n/hook/use-display-format-digits.hook';
import { defaultInstrumentAtom } from '../../../settings/constants/settings-atoms.constant';
import { CurrencyMarketAccountRow } from '../currency-market-account-row/currency-market-account-row';
import { CurrencyMarketPageSelector } from '../currency-market-page/currency-market-page.selector';

import type { InstrumentEntityInterface } from '@budgie/contracts';

interface Props {
    readonly instrument: Pick<InstrumentEntityInterface, 'id' | 'code'>;
}

const CRYPTO_ICON_SIZE = 28;
const CRYPTO_ICON_FALLBACK_STYLE = { width: CRYPTO_ICON_SIZE, height: CRYPTO_ICON_SIZE } as const;

export const CurrencyMarketAccounts = ({ instrument }: Props) => {
    const { t } = useLingui();
    const defaultInstrument = useAtomValue(defaultInstrumentAtom);
    const rows = AsyncResult.getOrElse(useLiveAtomValue(homeAccountRowsAtom(defaultInstrument.id)), () => []);
    const valuationRate = useUnitValuationRateQuery(instrument.id, defaultInstrument.id);
    const formatMoney = useDisplayFormatDigits();

    const accountRows = Arr.sort(
        rows.filter(row => row.account.isActive && row.account.instrumentId === instrument.id),
        Order.flip(Order.mapInput(Order.Number, (row: (typeof rows)[number]) => row.balance))
    );

    if (!isNotEmptyArray(accountRows)) {
        return null;
    }

    return (
        <GroupedListSection title={t`Held in`}>
            {accountRows.map(row => {
                const amount = convertFromMicroUnits(row.balance);
                const valueLabel = isDefined(valuationRate) ? formatMoney(amount * valuationRate, defaultInstrument.symbol) : null;
                const brokerageName = row.integrationProvider === ExternalSourceEnum.MANUAL ? row.integrationLabel : null;
                const account = { ...row.account, title: brokerageName ?? row.account.title };
                const leading = isDefined(brokerageName) ? (
                    <BankLogo bankProvider={ExternalSourceEnum.MANUAL} bankName={brokerageName} size={CRYPTO_ICON_SIZE} />
                ) : (
                    <Suspense fallback={<View className="rounded-full bg-surface-disc" style={CRYPTO_ICON_FALLBACK_STYLE} />}>
                        <LazyCryptoCurrencyIcon code={instrument.code} size={CRYPTO_ICON_SIZE} />
                    </Suspense>
                );

                return (
                    <CurrencyMarketAccountRow
                        key={row.account.id}
                        account={account}
                        leading={leading}
                        sync={row.sync}
                        instrumentCode={instrument.code}
                        amount={amount}
                        valueLabel={valueLabel}
                        testID={CurrencyMarketPageSelector.Account(instrument.code, row.account.id)}
                    />
                );
            })}
        </GroupedListSection>
    );
};
