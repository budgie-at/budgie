import { router } from 'expo-router';
import { use } from 'react';
import { Text } from 'react-native';

import { cn } from '../../../@generic/utils/cn.util';
import { YIELD_ROW_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/yield-row-max-font-size-multiplier.constant';
import { YieldScreenContext } from '../../context/yield-screen.context';
import { useYieldPositionRowText } from '../../hook/use-yield-position-row-text.hook';
import { useYieldPositionSubtitle } from '../../hook/use-yield-position-subtitle.hook';
import { PassiveIncomeSelector } from '../../selector/passive-income.selector';
import { YieldFilterAccessory } from '../yield-filter-accessory/yield-filter-accessory';
import { YieldPositionIcon } from '../yield-position-icon/yield-position-icon';
import { YieldRowSurface } from '../yield-row-surface/yield-row-surface';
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
        | 'kind'
        | 'earned'
        | 'rewardUnits'
        | 'tax'
        | 'annualYield'
        | 'accruing'
        | 'deadline'
        | 'section'
    >;
    readonly rangeCaption: string;
    readonly rowPosition: TransactionListRowPositionEnum;
}

export const YieldPositionRow = ({ position, rangeCaption, rowPosition }: Props) => {
    const { requestedKey } = use(YieldScreenContext);
    const subtitle = useYieldPositionSubtitle(position);
    const { amount, isAccruingOnly, accessibilityLabel } = useYieldPositionRowText(position, subtitle, rangeCaption);

    const handlePress = () => void router.setParams({ position: String(position.accountId), instrument: '', group: '', focus: '' });

    const isSelected = requestedKey.positionAccountId === position.accountId;
    const amountClassName = isAccruingOnly ? 'text-secondary-foreground' : 'font-semibold text-primary';
    const trailing = (
        <>
            <Text className={cn('text-[17px] tabular-nums', amountClassName)} maxFontSizeMultiplier={YIELD_ROW_MAX_FONT_SIZE_MULTIPLIER}>
                {amount}
            </Text>
            <YieldFilterAccessory isSelected={isSelected} isSelectable />
        </>
    );

    return (
        <YieldRowSurface position={rowPosition}>
            <YieldRow
                left={<YieldPositionIcon position={position} />}
                title={position.title}
                subtitle={subtitle}
                trailing={trailing}
                accessibilityLabel={accessibilityLabel}
                onPress={handlePress}
                testID={PassiveIncomeSelector.Position(position.accountId)}
            />
        </YieldRowSurface>
    );
};
