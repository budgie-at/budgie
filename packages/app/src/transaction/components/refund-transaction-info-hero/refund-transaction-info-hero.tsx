import { AmountField, AmountFieldText } from '@budgie/amount-input';
import { Text, View, useWindowDimensions } from 'react-native';

import { HeaderHandoffFade } from '../../../@generic/component/header-handoff-fade/header-handoff-fade';
import { TRANSACTION_INFO_MAX_FONT_SCALE } from '../../constant/transaction-info-max-font-scale.constant';
import { TRANSACTION_INFO_STACKED_FONT_SCALE } from '../../constant/transaction-info-stacked-font-scale.constant';
import { TransactionInfoHeroDate } from '../transaction-info-hero-date/transaction-info-hero-date';
import { TransactionInfoPageSelector } from '../transaction-info-page/transaction-info-page.selector';

import type { LayoutChangeEvent } from 'react-native';

interface Props {
    readonly amount: string;
    readonly title: string;
    readonly operatedAt: Date;
    readonly onAmountLayout: (event: LayoutChangeEvent) => void;
    readonly onTitleLayout: (event: LayoutChangeEvent) => void;
}

export const RefundTransactionInfoHero = ({ amount, title, operatedAt, onAmountLayout, onTitleLayout }: Props) => {
    const { fontScale } = useWindowDimensions();
    const largeText = fontScale > TRANSACTION_INFO_STACKED_FONT_SCALE;
    const heroClassName = largeText ? 'items-center pt-md pb-3xl' : 'items-center pt-3xl pb-5xl';
    const amountFontSize = largeText ? 34 : 40;

    return (
        <View className={heroClassName}>
            <HeaderHandoffFade onLayout={onAmountLayout} className="self-stretch">
                <AmountField fontSize={amountFontSize} className="self-stretch">
                    <AmountFieldText
                        adjustsFontSizeToFit
                        maxFontSizeMultiplier={TRANSACTION_INFO_MAX_FONT_SCALE}
                        minimumFontScale={0.6}
                        testID={TransactionInfoPageSelector.Amount}
                        className="leading-[48px] font-semibold tracking-[-1px] text-positive-strong text-center"
                        selectable
                    >
                        {amount}
                    </AmountFieldText>
                </AmountField>
            </HeaderHandoffFade>
            <HeaderHandoffFade onLayout={onTitleLayout} className="mt-xs">
                <Text
                    maxFontSizeMultiplier={TRANSACTION_INFO_MAX_FONT_SCALE}
                    className="text-[20px] leading-[25px] text-primary font-semibold text-center"
                    selectable
                >
                    {title}
                </Text>
            </HeaderHandoffFade>
            <TransactionInfoHeroDate operatedAt={operatedAt} />
        </View>
    );
};
