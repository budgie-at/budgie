import { useRef } from 'react';
import { Pressable, Text, TextInput, View, useWindowDimensions } from 'react-native';

import { GroupedListIcon } from '../../../@generic/component/grouped-list-icon/grouped-list-icon';
import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/row-primary-max-font-size-multiplier.constant';
import { cn } from '../../../@generic/utils/cn.util';
import { OnboardingBalanceField } from '../onboarding-balance-field/onboarding-balance-field';

import type { AccountEntityInterface } from '@budgie/contracts';

interface Props {
    readonly account: Pick<AccountEntityInterface, 'id' | 'title' | 'icon'>;
    readonly instrumentSymbol: string;
    readonly value: number;
    readonly onChangeValue: (accountId: number, value: number) => void;
    readonly onFocusAccount: (accountId: number) => void;
    readonly registerInput: (accountId: number, input: TextInput | null) => void;
}

export const OnboardingBalanceRow = ({ account, instrumentSymbol, value, onChangeValue, onFocusAccount, registerInput }: Props) => {
    const inputRef = useRef<TextInput | null>(null);
    const { fontScale } = useWindowDimensions();
    const isStacked = fontScale > MAX_FONT_SIZE_MULTIPLIER;
    const handleInputRef = (input: TextInput | null) => {
        inputRef.current = input;
        registerInput(account.id, input);
    };
    const title = (
        <Text
            maxFontSizeMultiplier={ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER}
            className={cn('text-primary text-[17px]', !isStacked && 'flex-1')}
        >
            {account.title}
        </Text>
    );
    const amountField = (
        <OnboardingBalanceField
            account={account}
            instrumentSymbol={instrumentSymbol}
            value={value}
            inputRef={handleInputRef}
            onChangeValue={onChangeValue}
            onFocusAccount={onFocusAccount}
        />
    );
    const titleContent = isStacked ? (
        <View className="gap-y-md self-stretch">
            {title}
            {amountField}
        </View>
    ) : (
        <View className="flex-row items-center justify-between gap-x-md">
            {title}
            {amountField}
        </View>
    );

    const handlePress = () => void inputRef.current?.focus();

    return (
        <Pressable accessible={false} onPress={handlePress}>
            <GroupedListRow left={<GroupedListIcon icon={account.icon} />} title={titleContent} />
        </Pressable>
    );
};
