import { financeChatLiveTextAtom, financeChatLiveToolAtom } from '@budgie/finance-chat';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { ActivityIndicator, Text, View } from 'react-native';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { PROTECTED_CAPTION_PLACEHOLDER } from '../../../@generic/constant/protected-caption-placeholder.constant';
import { useIsAmountProtected } from '../../../@generic/hook/use-is-amount-protected.hook';
import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';
import { FINANCE_CHAT_TOOL_PROGRESS } from '../../constant/finance-chat-text.constant';
import { useFinanceChatWaitingText } from '../../hook/use-finance-chat-waiting-text.hook';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatBubbleText } from '../finance-chat-bubble-text/finance-chat-bubble-text';

import type { FinanceGiftedMessageInterface } from '../../interface/finance-gifted-message.interface';
import type { MessageTextProps } from 'react-native-gifted-chat';

interface Props {
    readonly textProps: MessageTextProps<FinanceGiftedMessageInterface>;
}

export const FinanceChatStreamingText = ({ textProps }: Props) => {
    const { t } = useLingui();
    const liveText = useAtomValue(financeChatLiveTextAtom);
    const liveTool = useAtomValue(financeChatLiveToolAtom);
    const waitingText = useFinanceChatWaitingText(textProps.currentMessage.text);
    const isProtected = useIsAmountProtected();
    const statusText = isDefined(liveTool) ? t(FINANCE_CHAT_TOOL_PROGRESS[liveTool]) : waitingText;
    const answerText = isProtected ? PROTECTED_CAPTION_PLACEHOLDER : liveText;

    if (isNotEmptyString(liveText.trim())) {
        return <FinanceChatBubbleText text={answerText} position={textProps.position} />;
    }

    return (
        <View
            className="flex-row items-center gap-x-[8px]"
            accessibilityLiveRegion="polite"
            {...(isDefined(liveTool) && { testID: FinanceChatSelector.ToolProgress })}
        >
            <ActivityIndicator size="small" colorClassName="accent-secondary-foreground" />
            <Text
                className="text-secondary-foreground flex-1 text-[15px] leading-[24px]"
                maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}
            >
                {statusText}
            </Text>
        </View>
    );
};
