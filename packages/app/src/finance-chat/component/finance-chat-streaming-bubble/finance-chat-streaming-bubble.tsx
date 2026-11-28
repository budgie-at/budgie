import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { Text } from 'react-native';

import { isNotEmptyString } from '@rnw-community/shared';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { financeChatLiveTextAtom } from '../../constant/finance-chat-atoms.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatAssistantBubble } from '../finance-chat-assistant-bubble/finance-chat-assistant-bubble';
import { FinanceChatBubbleText } from '../finance-chat-bubble-text/finance-chat-bubble-text';

export const FinanceChatStreamingBubble = () => {
    const { t } = useLingui();
    const text = useAtomValue(financeChatLiveTextAtom);

    return (
        <FinanceChatAssistantBubble testID={FinanceChatSelector.StreamingRow}>
            {isNotEmptyString(text) ? (
                <FinanceChatBubbleText text={text} className="text-primary" />
            ) : (
                <Text className="text-primary text-[16px] leading-[22px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                    {t`Thinking…`}
                </Text>
            )}
        </FinanceChatAssistantBubble>
    );
};
