import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';

import { GroupedListIcon } from '../../../@generic/component/grouped-list-icon/grouped-list-icon';
import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { Icon } from '../../../@generic/component/icon/icon';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { FINANCE_CHAT_MODEL_NAME } from '../../constant/finance-chat-text.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';

export const FinanceChatModelRow = () => {
    const { t } = useLingui();
    const model = useSetting('financeChatModel');

    const handlePress = () => {
        router.push('/finance-chat-model');
    };

    return (
        <GroupedListRow
            title={t`Chat model`}
            subtitle={t(FINANCE_CHAT_MODEL_NAME[model])}
            left={<GroupedListIcon icon={UserIconNameEnum.Sparkles} />}
            right={<Icon icon={UserIconNameEnum.ChevronRight} className="text-secondary-foreground" size={18} />}
            onPress={handlePress}
            testID={FinanceChatSelector.SettingsModelRow}
        />
    );
};
