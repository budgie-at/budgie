import { FinanceChatModelEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import Animated from 'react-native-reanimated';

import { isNotEmptyString } from '@rnw-community/shared';

import { delayedFlagAtom } from '../../../@generic/constant/delayed-flag-atom.constant';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { useSkeletonPulseStyle } from '../../../@generic/hook/use-skeleton-pulse-style/use-skeleton-pulse-style.hook';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { financeChatLiveTextAtom } from '../../constant/finance-chat-atoms.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatAssistantBubble } from '../finance-chat-assistant-bubble/finance-chat-assistant-bubble';
import { FinanceChatBubbleText } from '../finance-chat-bubble-text/finance-chat-bubble-text';

const SLOW_ANSWER_MS = 10_000;

export const FinanceChatStreamingBubble = () => {
    const { t } = useLingui();
    const text = useAtomValue(financeChatLiveTextAtom);
    const model = useSetting('financeChatModel');
    const pulseStyle = useSkeletonPulseStyle();
    const isSlow = useAtomValue(delayedFlagAtom([true, SLOW_ANSWER_MS]));
    const visibleText = text.trim();
    const slowLabel = model === FinanceChatModelEnum.QWEN_1_7B ? t`Still thinking… Budgie Lite is slower` : t`Still thinking…`;
    const waitingLabel = isSlow ? slowLabel : t`Thinking…`;

    return (
        <FinanceChatAssistantBubble testID={FinanceChatSelector.StreamingRow}>
            {isNotEmptyString(visibleText) ? (
                <FinanceChatBubbleText text={text} className="text-primary" />
            ) : (
                <Animated.Text
                    className="text-primary text-[16px] leading-[22px]"
                    style={pulseStyle}
                    maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
                >
                    {waitingLabel}
                </Animated.Text>
            )}
        </FinanceChatAssistantBubble>
    );
};
