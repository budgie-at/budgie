import { router } from 'expo-router';
import { Text } from 'react-native';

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
    const handlePress = () => {
        if (isDefined(integrationId)) {
            router.push({ pathname: '/bank-integration/[id]', params: { id: String(integrationId) } });
        }
    };

    return (
        <GroupedListRow
            testID={testID}
            left={<BankLogo {...(isDefined(externalSource) && { bankProvider: externalSource })} size={36} />}
            {...(isDefined(integrationId) && { onPress: handlePress })}
            title={
                <Text maxFontSizeMultiplier={ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER} className="text-primary text-[17px]">
                    {account.title}
                </Text>
            }
            subtitle={
                <Text
                    maxFontSizeMultiplier={ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER}
                    className="text-secondary-foreground text-[13px] leading-[18px]"
                >
                    {caption}
                </Text>
            }
            right={
                <Text
                    maxFontSizeMultiplier={ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER}
                    numberOfLines={1}
                    className="text-primary text-[17px] font-medium tabular-nums text-right"
                >
                    {`${sign}${instrumentSymbol}${format.format(Math.abs(balance))}`}
                </Text>
            }
        />
    );
};
