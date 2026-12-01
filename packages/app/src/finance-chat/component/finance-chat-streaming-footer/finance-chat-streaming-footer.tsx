import { FinanceChatPhaseEnum, financeChatLiveToolAtom, financeChatPhaseAtom } from '@budgie/finance-chat';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { FinanceChatStreamingBubble } from '../finance-chat-streaming-bubble/finance-chat-streaming-bubble';
import { FinanceChatToolProgressRow } from '../finance-chat-tool-progress-row/finance-chat-tool-progress-row';

export const FinanceChatStreamingFooter = () => {
    const phase = useAtomValue(financeChatPhaseAtom);
    const liveTool = useAtomValue(financeChatLiveToolAtom);

    if (phase !== FinanceChatPhaseEnum.ANSWERING) {
        return null;
    }

    const toolProgress = isDefined(liveTool) ? <FinanceChatToolProgressRow tool={liveTool} /> : null;

    return (
        <View>
            {toolProgress}
            <FinanceChatStreamingBubble />
        </View>
    );
};
