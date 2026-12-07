import { router } from 'expo-router';
import { Pressable, Text } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/row-primary-max-font-size-multiplier.constant';
import { useAmountFormat } from '../../../@generic/hook/use-amount-format.hook';
import { useAccountBalanceQuery } from '../../../account/query/use-account-balance.query';

import type { AccountEntityInterface } from '@budgie/contracts';

interface Props {
    readonly account: Pick<AccountEntityInterface, 'id' | 'title' | 'integrationId'>;
    readonly instrumentSymbol: string;
    readonly testID: string;
}

export const OnboardingBankBalanceRow = ({ account, instrumentSymbol, testID }: Props) => {
    const { balance } = useAccountBalanceQuery(account.id);
    const format = useAmountFormat(0);
    const sign = balance < 0 ? '−' : '';
    const { integrationId } = account;
    const hasIntegration = isDefined(integrationId);
    const handlePress = () => {
        if (isDefined(integrationId)) {
            router.push({ pathname: '/bank-integration/[id]', params: { id: String(integrationId) } });
        }
    };

    return (
        <Pressable testID={testID} accessibilityRole="button" disabled={!hasIntegration} onPress={handlePress}>
            <GroupedListRow
                title={account.title}
                right={
                    <Text
                        maxFontSizeMultiplier={ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER}
                        numberOfLines={1}
                        className="text-primary shrink-0 text-[17px] font-medium tabular-nums text-right"
                    >
                        {`${sign}${instrumentSymbol}${format.format(Math.abs(balance))}`}
                    </Text>
                }
            />
        </Pressable>
    );
};
