import { UserIconNameEnum } from '@budgie/contracts';
import { financeChatMessagesAtom } from '@budgie/finance-chat';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';

import { isEmptyArray } from '@rnw-community/shared';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { Icon } from '../../../@generic/component/icon/icon';
import { FinanceChatReadinessEnum } from '../../enum/finance-chat-readiness.enum';
import { useFinanceChatReadiness } from '../../hook/use-finance-chat-readiness.hook';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { runFinanceChatConversation } from '../../utils/run-finance-chat-conversation.util';

export const FinanceChatNewChatButton = () => {
    const { t } = useLingui();
    const isEmpty = useAtomValue(financeChatMessagesAtom, messages => isEmptyArray(messages));
    const isChatDisabled = useFinanceChatReadiness() === FinanceChatReadinessEnum.CHAT_DISABLED;

    const handlePress = () => {
        runFinanceChatConversation(service => service.reset);
    };

    if (isEmpty || isChatDisabled) {
        return null;
    }

    return (
        <HapticPressable
            accessibilityLabel={t`New chat`}
            accessibilityRole="button"
            className="min-h-[44px] min-w-[44px] items-center justify-center"
            onPress={handlePress}
            testID={FinanceChatSelector.NewChatButton}
        >
            <Icon icon={UserIconNameEnum.SquarePen} className="text-primary" size={22} />
        </HapticPressable>
    );
};
