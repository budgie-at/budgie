import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { BankLogo } from '../../../@generic/component/bank-logo/bank-logo';
import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/row-primary-max-font-size-multiplier.constant';
import { useAmountFormat } from '../../../@generic/hook/use-amount-format.hook';
import { useAccountBalanceQuery } from '../../../account/query/use-account-balance.query';

import type { AccountEntityInterface } from '@budgie/contracts';

interface Props {
    readonly account: Pick<AccountEntityInterface, 'id' | 'title' | 'externalSource' | 'integrationId'>;
    readonly instrumentSymbol: string;
    readonly caption: string;
    readonly testID: string;
}

export const OnboardingBankBalanceRow = ({ account, instrumentSymbol, caption, testID }: Props) => {
    const { balance } = useAccountBalanceQuery(account.id);
    const format = useAmountFormat(0);
    const sign = balance < 0 ? '−' : '';
    const { integrationId, externalSource } = account;
    const hasIntegration = isDefined(integrationId);
    const handlePress = () => {
        if (isDefined(integrationId)) {
            router.push({ pathname: '/bank-integration/[id]', params: { id: String(integrationId) } });
        }
    };

    const rowContent = (
        <View className="flex-row items-center gap-x-md">
            <View className="min-w-0 flex-1 gap-y-xxs">
                <Text maxFontSizeMultiplier={ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER} className="text-primary text-[17px]">
                    {account.title}
                </Text>
                <Text
                    maxFontSizeMultiplier={ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER}
                    className="text-secondary-foreground text-[13px] leading-[18px]"
                >
                    {caption}
                </Text>
            </View>
            <Text
                maxFontSizeMultiplier={ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER}
                numberOfLines={1}
                className="text-primary shrink-0 text-[17px] font-medium tabular-nums text-right"
            >
                {`${sign}${instrumentSymbol}${format.format(Math.abs(balance))}`}
            </Text>
        </View>
    );

    return (
        <Pressable testID={testID} accessibilityRole="button" disabled={!hasIntegration} onPress={handlePress}>
            <GroupedListRow
                left={<BankLogo {...(isDefined(externalSource) && { bankProvider: externalSource })} size={36} />}
                title={rowContent}
            />
        </Pressable>
    );
};
