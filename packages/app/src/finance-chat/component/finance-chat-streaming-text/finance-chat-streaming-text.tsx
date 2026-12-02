import { financeChatLiveTextAtom } from '@budgie/finance-chat';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { MessageText } from 'react-native-gifted-chat';
import Animated from 'react-native-reanimated';

import { isNotEmptyString } from '@rnw-community/shared';

import { PROTECTED_CAPTION_PLACEHOLDER } from '../../../@generic/constant/protected-caption-placeholder.constant';
import { useIsAmountProtected } from '../../../@generic/hook/use-is-amount-protected.hook';
import { useSkeletonPulseStyle } from '../../../@generic/hook/use-skeleton-pulse-style/use-skeleton-pulse-style.hook';
import { useFinanceChatWaitingText } from '../../hook/use-finance-chat-waiting-text.hook';

import type { FinanceGiftedMessageInterface } from '../../interface/finance-gifted-message.interface';
import type { MessageTextProps } from 'react-native-gifted-chat';

interface Props {
    readonly textProps: MessageTextProps<FinanceGiftedMessageInterface>;
}

export const FinanceChatStreamingText = ({ textProps }: Props) => {
    const liveText = useAtomValue(financeChatLiveTextAtom);
    const waitingText = useFinanceChatWaitingText(textProps.currentMessage.text);
    const isProtected = useIsAmountProtected();
    const pulseStyle = useSkeletonPulseStyle();
    const hasText = isNotEmptyString(liveText.trim());
    const visibleText = hasText ? liveText : waitingText;
    const text = isProtected ? PROTECTED_CAPTION_PLACEHOLDER : visibleText;
    const visibleMessage = { ...textProps.currentMessage, text };
    const content = <MessageText {...textProps} currentMessage={visibleMessage} />;

    if (hasText) {
        return content;
    }

    return <Animated.View style={pulseStyle}>{content}</Animated.View>;
};
