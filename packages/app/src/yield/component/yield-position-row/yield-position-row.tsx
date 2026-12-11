import { AccountTypeEnum, InstrumentTypeEnum, UserIconNameEnum } from '@budgie/contracts';
import { router } from 'expo-router';
import { Suspense, use } from 'react';
import { View } from 'react-native';

import { GroupedListIcon } from '../../../@generic/component/grouped-list-icon/grouped-list-icon';
import { LazyCryptoCurrencyIcon } from '../../../@generic/component/lazy-crypto-currency-icon/lazy-crypto-currency-icon';
import { TransactionRowSurface } from '../../../transaction/components/transaction-row-surface/transaction-row-surface';
import { YieldScreenContext } from '../../context/yield-screen.context';
import { useYieldPositionRowText } from '../../hook/use-yield-position-row-text.hook';
import { useYieldPositionSubtitle } from '../../hook/use-yield-position-subtitle.hook';
import { PassiveIncomeSelector } from '../../selector/passive-income.selector';
import { YieldRow } from '../yield-row/yield-row';

import type { TransactionListRowPositionEnum } from '../../../transaction/enum/transaction-list-row-position.enum';
import type { YieldPositionSummaryInterface } from '@budgie/market';

interface Props {
    readonly position: Pick<
        YieldPositionSummaryInterface,
        | 'accountId'
        | 'title'
        | 'accountType'
        | 'instrumentCode'
        | 'instrumentType'
        | 'earned'
        | 'rewardUnits'
        | 'tax'
        | 'annualYield'
        | 'accruing'
        | 'deadline'
        | 'payoutCount'
    >;
    readonly rangeCaption: string;
    readonly rowPosition: TransactionListRowPositionEnum;
}

const CRYPTO_ICON_SIZE = 36;
const CRYPTO_ICON_FALLBACK_STYLE = { width: CRYPTO_ICON_SIZE, height: CRYPTO_ICON_SIZE } as const;

export const YieldPositionRow = ({ position, rangeCaption, rowPosition }: Props) => {
    const { screenKey } = use(YieldScreenContext);
    const subtitle = useYieldPositionSubtitle(position);
    const { trailing, trailingSecondary, accessibilityLabel } = useYieldPositionRowText(position, rangeCaption);

    const handlePress = () =>
        void router.push({ pathname: '/passive-income', params: { position: String(position.accountId), range: screenKey.key.range } });

    const { title } = position;
    const isCrypto = position.instrumentType === InstrumentTypeEnum.CRYPTO;
    const accountIcon =
        position.accountType === AccountTypeEnum.DEPOSIT || position.accountType === AccountTypeEnum.SAVINGS
            ? UserIconNameEnum.PiggyBank
            : UserIconNameEnum.Landmark;
    const left = isCrypto ? (
        <Suspense fallback={<View className="rounded-full bg-surface-disc" style={CRYPTO_ICON_FALLBACK_STYLE} />}>
            <LazyCryptoCurrencyIcon code={position.instrumentCode} size={CRYPTO_ICON_SIZE} />
        </Suspense>
    ) : (
        <GroupedListIcon icon={accountIcon} />
    );

    return (
        <TransactionRowSurface position={rowPosition}>
            <YieldRow
                left={left}
                title={title}
                subtitle={subtitle}
                trailing={trailing}
                secondary={trailingSecondary}
                accessibilityLabel={accessibilityLabel}
                onPress={handlePress}
                testID={PassiveIncomeSelector.Position(position.accountId)}
            />
        </TransactionRowSurface>
    );
};
