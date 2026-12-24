import { ExternalSourceEnum, UserIconNameEnum } from '@budgie/contracts';
import { isLiveSync } from '@budgie/sync';
import { useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';

import { isDefined } from '@rnw-community/shared';

import { GroupedListIcon } from '../../../@generic/component/grouped-list-icon/grouped-list-icon';
import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { useAccountSync } from '../../hook/use-account-sync.hook';

import { AccountConnectBankRowSelector } from './account-connect-bank-row.selector';

interface Props {
    readonly accountId: number;
}

export const AccountConnectBankRow = ({ accountId }: Props) => {
    const { t } = useLingui();
    const { sync } = useAccountSync(accountId);

    if (isDefined(sync) && isLiveSync(sync)) {
        return null;
    }

    const handlePress = () =>
        void router.push({
            pathname: '/create-account/[type]',
            params: { type: ExternalSourceEnum.ENABLE_BANKING, connectAccountId: String(accountId) }
        });

    return (
        <GroupedListSection
            footer={t`Keeps this account and its history. New transactions come from your bank, starting the day after the last one.`}
        >
            <GroupedListRow
                left={<GroupedListIcon icon={UserIconNameEnum.Landmark} />}
                title={t`Connect to bank`}
                onPress={handlePress}
                testID={AccountConnectBankRowSelector.Row}
            />
        </GroupedListSection>
    );
};
