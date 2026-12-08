import { useLingui } from '@lingui/react/macro';
import { View } from 'react-native';

import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { runFinanceChatConversation } from '../../utils/run-finance-chat-conversation.util';
import { FinanceChatCircleButton } from '../finance-chat-circle-button/finance-chat-circle-button';

export const FinanceChatStopButton = () => {
    const { t } = useLingui();

    const handleStop = () => {
        runFinanceChatConversation(service => service.stop());
    };

    return (
        <FinanceChatCircleButton label={t`Stop`} onPress={handleStop} isFilled testID={FinanceChatSelector.Composer.Stop}>
            <View className="h-[14px] w-[14px] rounded-[3px] bg-primary-reverse" />
        </FinanceChatCircleButton>
    );
};
