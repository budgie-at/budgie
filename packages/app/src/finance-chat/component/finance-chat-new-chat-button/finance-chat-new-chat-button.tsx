import { UserIconNameEnum, logAndContinue } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';

import { isEmptyArray } from '@rnw-community/shared';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { Icon } from '../../../@generic/component/icon/icon';
import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { financeChatMessagesAtom } from '../../constant/finance-chat-atoms.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatConversationService } from '../../service/finance-chat-conversation.service';

export const FinanceChatNewChatButton = () => {
    const { t } = useLingui();
    const messages = useAtomValue(financeChatMessagesAtom);
    const isEmpty = isEmptyArray(messages);
    const accessibilityState = { disabled: isEmpty };
    const iconClassName = isEmpty ? 'text-primary/30' : 'text-primary';

    const handlePress = () => {
        appRuntime.runFork(logAndContinue(Effect.flatMap(FinanceChatConversationService, service => service.reset())));
    };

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
