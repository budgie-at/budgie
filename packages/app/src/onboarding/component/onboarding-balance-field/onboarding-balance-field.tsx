import { AmountField, AmountFieldInput, AmountFieldPrefix } from '@budgie/amount-input';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { useResolveClassNames } from 'uniwind';

import { MAX_CHROME_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-chrome-font-size-multiplier.constant';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { useAmountFormat } from '../../../@generic/hook/use-amount-format.hook';
import { cn } from '../../../@generic/utils/cn.util';
import { defaultInstrumentAtom } from '../../../settings/constants/settings-atoms.constant';
import { OnboardingBalanceRowSelector } from '../onboarding-balance-row/onboarding-balance-row.selector';

import type { AccountEntityInterface } from '@budgie/contracts';
import type { RefObject } from 'react';
import type { TextInput } from 'react-native';

interface Props {
    readonly account: Pick<AccountEntityInterface, 'id' | 'title'>;
    readonly value: number;
    readonly inputRef: RefObject<TextInput | null>;
    readonly onChangeValue: (accountId: number, value: number) => void;
}

export const OnboardingBalanceField = ({ account, value, inputRef, onChangeValue }: Props) => {
    const [isFocused, setIsFocused] = useState(false);
    const { fontScale } = useWindowDimensions();
    const { color } = useResolveClassNames('text-primary');
    const currencySymbol = useAtomValue(defaultInstrumentAtom).symbol;
    const format = useAmountFormat(0);
    const handleChangeValue = (nextValue: number) => void onChangeValue(account.id, nextValue);
    const handleFocus = () => void setIsFocused(true);
    const handleBlur = () => void setIsFocused(false);
    const focusClassName = isFocused ? 'border-primary' : 'border-transparent';
    const widthClassName = fontScale > MAX_FONT_SIZE_MULTIPLIER ? 'self-stretch' : 'min-w-[104px] max-w-[132px] flex-1';
    const symbolClassName = value === 0 && !isFocused ? 'text-secondary-foreground' : 'text-primary';

    return (
        <View
            pointerEvents="none"
            className={cn(
                'min-h-[44px] justify-center rounded-[10px] border-[1.5px] bg-surface px-md dark:bg-surface-fill',
                widthClassName,
                focusClassName
            )}
        >
            <AmountField fontSize={19} minimumFontScale={0.5}>
                <AmountFieldPrefix className={symbolClassName} maxFontSizeMultiplier={MAX_CHROME_FONT_SIZE_MULTIPLIER}>
                    {currencySymbol}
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
