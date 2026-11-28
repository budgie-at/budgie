import { UserIconNameEnum, logAndContinue } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';

import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatConversationService } from '../../service/finance-chat-conversation.service';
import { FinanceChatCircleButton } from '../finance-chat-circle-button/finance-chat-circle-button';

export const FinanceChatStopButton = () => {
    const { t } = useLingui();

    const handleStop = () => {
        appRuntime.runFork(logAndContinue(Effect.flatMap(FinanceChatConversationService, service => service.stop())));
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
