import { UserIconNameEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';

import { isEmptyArray } from '@rnw-community/shared';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { Icon } from '../../../@generic/component/icon/icon';
import { financeChatMessagesAtom } from '../../constant/finance-chat-atoms.constant';
import { FinanceChatReadinessEnum } from '../../enum/finance-chat-readiness.enum';
import { useFinanceChatReadiness } from '../../hook/use-finance-chat-readiness.hook';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { runFinanceChatConversation } from '../../utils/run-finance-chat-conversation.util';

export const FinanceChatNewChatButton = () => {
    const { t } = useLingui();
    const messages = useAtomValue(financeChatMessagesAtom);
    const isEmpty = isEmptyArray(messages);
    const accessibilityState = { disabled: isEmpty };
    const iconClassName = isEmpty ? 'text-primary/30' : 'text-primary';

    const isChatDisabled = useFinanceChatReadiness() === FinanceChatReadinessEnum.CHAT_DISABLED;

    const handlePress = () => {
        runFinanceChatConversation(service => service.reset);
    };

    if (isChatDisabled) {
        return null;
    }

    return (
        <HapticPressable
            accessibilityLabel={t`New chat`}
            accessibilityRole="button"
            accessibilityState={accessibilityState}
            className="min-h-[44px] min-w-[44px] items-center justify-center"
            disabled={isEmpty}
            onPress={handlePress}
            testID={FinanceChatSelector.NewChatButton}
        >
            <Icon icon={UserIconNameEnum.SquarePen} className={iconClassName} size={22} />
        </HapticPressable>
    );
};
