import { AmountField, AmountFieldInput, AmountFieldPrefix } from '@budgie/amount-input';
import { useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { useResolveClassNames } from 'uniwind';

import { MAX_CHROME_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-chrome-font-size-multiplier.constant';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { useAmountFormat } from '../../../@generic/hook/use-amount-format.hook';
import { cn } from '../../../@generic/utils/cn.util';
import { OnboardingBalanceRowSelector } from '../onboarding-balance-row/onboarding-balance-row.selector';

import type { AccountEntityInterface } from '@budgie/contracts';
import type { Ref } from 'react';
import type { TextInput } from 'react-native';

interface Props {
    readonly account: Pick<AccountEntityInterface, 'id' | 'title'>;
    readonly instrumentSymbol: string;
    readonly value: number;
    readonly inputRef: Ref<TextInput>;
    readonly onChangeValue: (accountId: number, value: number) => void;
    readonly onFocusAccount: (accountId: number) => void;
}

export const OnboardingBalanceField = ({ account, instrumentSymbol, value, inputRef, onChangeValue, onFocusAccount }: Props) => {
    const [isFocused, setIsFocused] = useState(false);
    const { fontScale } = useWindowDimensions();
    const { color } = useResolveClassNames('text-primary');
    const format = useAmountFormat(0);
    const handleChangeValue = (nextValue: number) => void onChangeValue(account.id, nextValue);
    const handleFocus = () => {
        setIsFocused(true);
        onFocusAccount(account.id);
    };
    const handleBlur = () => void setIsFocused(false);
    const focusClassName = isFocused ? 'border-primary' : 'border-transparent';
    const widthClassName = fontScale > MAX_FONT_SIZE_MULTIPLIER ? 'self-stretch' : 'w-[132px] shrink-0';
    const symbolClassName = value === 0 && !isFocused ? 'text-secondary-foreground' : 'text-primary';
    const pointerEvents = isFocused ? 'auto' : 'none';

    return (
        <View
            pointerEvents={pointerEvents}
            className={cn(
                'min-h-[44px] justify-center rounded-[10px] border-[1.5px] bg-surface px-md dark:bg-surface-fill',
                widthClassName,
                focusClassName
            )}
        >
            <AmountField fontSize={19} minimumFontScale={0.5} align="end">
                <AmountFieldPrefix className={symbolClassName} maxFontSizeMultiplier={MAX_CHROME_FONT_SIZE_MULTIPLIER}>
                    {instrumentSymbol}
                </AmountFieldPrefix>
                <AmountFieldInput
                    ref={inputRef}
                    accessibilityLabel={account.title}
                    testID={OnboardingBalanceRowSelector.Amount(account.id)}
                    value={value}
                    format={format}
                    onChangeValue={handleChangeValue}
                    groupWhileEditing
                    onFocus={handleFocus}
                    onBlur={handleBlur}
                    className="text-primary tabular-nums"
                    placeholderTextColorClassName="accent-secondary-foreground"
                    placeholder="0"
                    maxFontSizeMultiplier={MAX_CHROME_FONT_SIZE_MULTIPLIER}
                    selectionColor={color}
                    cursorColor={color}
                    selectTextOnFocus
                />
            </AmountField>
        </View>
    );
};
