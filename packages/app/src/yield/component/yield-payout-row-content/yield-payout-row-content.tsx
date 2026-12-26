import { TransactionTypeEnum } from '@budgie/contracts';
import { router } from 'expo-router';
import { use } from 'react';
import { Text, View } from 'react-native';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { cn } from '../../../@generic/utils/cn.util';
import { getTransactionHref } from '../../../transaction/utils/get-transaction-href.util';
import { YIELD_ROW_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/yield-row-max-font-size-multiplier.constant';
import { YIELD_SOURCE_FOCUS } from '../../constant/yield-source-focus.constant';
import { YieldScreenContext } from '../../context/yield-screen.context';
import { useYieldPayoutRowText } from '../../hook/use-yield-payout-row-text.hook';
import { PassiveIncomeSelector } from '../../selector/passive-income.selector';
import { getYieldPayoutPositionId } from '../../utils/get-yield-payout-position-id.util';
import { YieldPayoutIcon } from '../yield-payout-icon/yield-payout-icon';
import { YieldRowChevron } from '../yield-row-chevron/yield-row-chevron';
import { YieldRow } from '../yield-row/yield-row';

import type { YieldPayoutRowPropsInterface } from '../../interface/yield-payout-row-props.interface';

interface Props extends YieldPayoutRowPropsInterface {
    readonly className?: string;
}

const AMOUNT_CLASSNAME = 'text-[17px] font-semibold tabular-nums';
const TAX_CLASSNAME = 'text-secondary-foreground';
const INCOME_CLASSNAME = 'text-primary';
const TAX_TEXT_CLASSNAME = 'text-[13px] tabular-nums text-secondary-foreground';

export const YieldPayoutRowContent = ({ transaction, tax, siblings, isUnassigned, dateFormat, className }: Props) => {
    const { kind, cryptoCode, isTax, isMerged, title, subtitle, trailingText, taxText } = useYieldPayoutRowText(
        transaction,
        tax,
        siblings,
        dateFormat
    );

    const { screenKey } = use(YieldScreenContext);

    const positionAccountId = getYieldPayoutPositionId(transaction);

    const isScoped = isDefined(screenKey.key.positionAccountId);
    const canDrillDown = isMerged && isDefined(positionAccountId) && !isScoped;

    const handlePress = () => {
        if (canDrillDown) {
            router.setParams({ position: String(positionAccountId), instrument: '', group: '', focus: '' });

            return;
        }

        if (isUnassigned && transaction.type === TransactionTypeEnum.INCOME) {
            router.push({ pathname: '/transactions/[id]/income', params: { id: String(transaction.id), focus: YIELD_SOURCE_FOCUS } });

            return;
        }

        router.push(getTransactionHref(transaction));
    };

    const onPress = isMerged && !canDrillDown ? null : handlePress;
    const amountClassName = cn(AMOUNT_CLASSNAME, isTax ? TAX_CLASSNAME : INCOME_CLASSNAME);

    const icon = isScoped ? null : <YieldPayoutIcon kind={kind} cryptoCode={cryptoCode} />;
    const trailing = (
        <>
            <View className="items-end">
                <Text className={amountClassName} maxFontSizeMultiplier={YIELD_ROW_MAX_FONT_SIZE_MULTIPLIER}>
                    {trailingText}
                </Text>
                {isNotEmptyString(taxText) ? (
                    <Text className={TAX_TEXT_CLASSNAME} maxFontSizeMultiplier={YIELD_ROW_MAX_FONT_SIZE_MULTIPLIER}>
                        {taxText}
                    </Text>
                ) : null}
            </View>
            {isDefined(onPress) ? <YieldRowChevron /> : null}
        </>
    );

    return (
        <YieldRow
            left={icon}
            title={title}
            className={className}
            subtitle={subtitle}
            trailing={trailing}
            accessibilityLabel={[title, subtitle, trailingText, taxText].filter(isNotEmptyString).join(', ')}
            onPress={onPress}
            testID={PassiveIncomeSelector.Payout(transaction.id)}
        />
    );
};
