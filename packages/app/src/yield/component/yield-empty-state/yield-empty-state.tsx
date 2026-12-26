import { AccountTypeEnum, UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';
import { View } from 'react-native';

import { Button } from '../../../@generic/component/button/button';
import { EmptyState } from '../../../@generic/component/empty-state/empty-state';
import { PassiveIncomeSelector } from '../../selector/passive-income.selector';

export const YieldEmptyState = () => {
    const { t } = useLingui();

    const handleConnect = () => void router.push('/create-account');
    const handleAddDeposit = () => void router.push({ pathname: '/create-account/[type]', params: { type: AccountTypeEnum.DEPOSIT } });

    return (
        <View className="flex-1 justify-center gap-y-xl px-5xl" testID={PassiveIncomeSelector.EmptyState}>
            <EmptyState
                icon={UserIconNameEnum.Sprout}
                title={t`No passive income yet`}
                titleClassName="text-center text-xl font-semibold text-primary"
                description={t`Staking rewards, dividends, distributions and interest will show up here.`}
                descriptionClassName="max-w-[300px] text-center text-[15px] text-secondary-foreground"
            />
            <View className="max-w-full items-center gap-y-xs">
                <Button
                    variant="cta"
                    size="sm"
                    leftIcon={UserIconNameEnum.Link}
                    content={t`Connect an exchange`}
                    onPress={handleConnect}
                    className="max-w-full rounded-full px-5xl"
                />
                <Button
                    variant="ghost"
                    size="sm"
                    leftIcon={UserIconNameEnum.PiggyBank}
                    content={t`Add a deposit`}
                    onPress={handleAddDeposit}
                    className="border-0 bg-transparent"
                />
            </View>
        </View>
    );
};
