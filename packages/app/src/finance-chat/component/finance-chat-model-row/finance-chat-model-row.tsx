import { UserIconNameEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';

import { isDefined } from '@rnw-community/shared';

import { GroupedListIcon } from '../../../@generic/component/grouped-list-icon/grouped-list-icon';
import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { Icon } from '../../../@generic/component/icon/icon';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { financeChatAppleAvailabilityAtom } from '../../constant/finance-chat-apple-availability-atom.constant';
import { FINANCE_CHAT_MODEL_NAME, FINANCE_CHAT_UNAVAILABLE_REASON } from '../../constant/finance-chat-text.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { isFinanceChatModelUsable } from '../../utils/is-finance-chat-model-usable.util';

export const FinanceChatModelRow = () => {
    const { t } = useLingui();
    const model = useSetting('aiLanguageModel');
    const availability = useAtomValue(financeChatAppleAvailabilityAtom);

    const isUsable = isFinanceChatModelUsable(model, availability);
    const unavailableSubtitle = isDefined(availability.reason)
        ? t(FINANCE_CHAT_UNAVAILABLE_REASON[availability.reason])
        : t`Doesn’t support the current language`;
    const subtitle = isUsable ? t(FINANCE_CHAT_MODEL_NAME[model]) : unavailableSubtitle;

    const handlePress = () => {
        router.push('/finance-chat-model');
    };

    return (
        <GroupedListRow
            title={t`AI model`}
            subtitle={subtitle}
            left={<GroupedListIcon icon={UserIconNameEnum.Sparkles} />}
            right={<Icon icon={UserIconNameEnum.ChevronRight} className="text-secondary-foreground" size={18} />}
            onPress={handlePress}
            testID={FinanceChatSelector.SettingsModelRow}
        />
    );
};
