import { useLingui } from '@lingui/react/macro';
import { View } from 'react-native';

import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { CreateEnableBankingAccountSelector } from '../create-enable-banking-account/create-enable-banking-account.selector';

interface Props {
    readonly onPress: () => void;
}

export const EnableBankingChangeKeyRow = ({ onPress }: Props) => {
    const { t } = useLingui();

    return (
        <View className="self-stretch pt-3xl">
            <GroupedListSection>
                <GroupedListRow
                    title={t`Use another key`}
                    subtitle={t`Replace the Enable Banking key saved on this phone`}
                    onPress={onPress}
                    testID={CreateEnableBankingAccountSelector.ChangeKeyRow}
                />
            </GroupedListSection>
        </View>
    );
};
