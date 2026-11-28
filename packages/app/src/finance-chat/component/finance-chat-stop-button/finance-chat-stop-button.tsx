import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';

import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { runFinanceChatConversation } from '../../utils/run-finance-chat-conversation.util';
import { FinanceChatCircleButton } from '../finance-chat-circle-button/finance-chat-circle-button';

export const FinanceChatStopButton = () => {
    const { t } = useLingui();

    const handleStop = () => {
        runFinanceChatConversation(service => service.stop);
    };

    return (
        <FinanceChatCircleButton
            icon={UserIconNameEnum.CircleStop}
            label={t`Stop`}
            onPress={handleStop}
            isFilled
            testID={FinanceChatSelector.Composer.Stop}
        />
    );
};
