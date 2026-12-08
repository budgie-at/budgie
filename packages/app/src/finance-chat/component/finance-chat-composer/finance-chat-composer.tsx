import { Trans } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';
import { useFinanceChatDictationState } from '../../hook/use-finance-chat-dictation-state.hook';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatComposerInput } from '../finance-chat-composer-input/finance-chat-composer-input';
import { FinanceChatComposerSend } from '../finance-chat-composer-send/finance-chat-composer-send';
import { FinanceChatDictation } from '../finance-chat-dictation/finance-chat-dictation';
import { FinanceChatInputToolbar } from '../finance-chat-input-toolbar/finance-chat-input-toolbar';

import type { FinanceGiftedMessageInterface } from '../../interface/finance-gifted-message.interface';
import type { ComposerProps, InputToolbarProps, SendProps } from 'react-native-gifted-chat';

interface Props {
    readonly toolbarProps: InputToolbarProps<FinanceGiftedMessageInterface>;
}

export const FinanceChatComposer = ({ toolbarProps }: Props) => {
    const { isListening, isVoiceMissed, handleTyping, handleStart, handleCancel, handleFinish } = useFinanceChatDictationState();

    const renderComposer = (composerProps: ComposerProps) => (
        <FinanceChatComposerInput composerProps={composerProps} onTyping={handleTyping} />
    );

    const renderSend = (sendProps: SendProps<FinanceGiftedMessageInterface>) => (
        <FinanceChatComposerSend sendProps={sendProps} onStartDictation={handleStart} />
    );

    if (isListening) {
        return <FinanceChatDictation onFinish={handleFinish} onCancel={handleCancel} />;
    }

    return (
        <View>
            {isVoiceMissed ? (
                <Text
                    accessibilityLiveRegion="polite"
                    className="text-secondary-foreground px-5xl pt-[8px] text-[13px]"
                    maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}
                    testID={FinanceChatSelector.VoiceMissed}
                >
                    <Trans>Didn’t catch that. Tap the mic to try again.</Trans>
                </Text>
            ) : null}
            <FinanceChatInputToolbar {...toolbarProps} renderComposer={renderComposer} renderSend={renderSend} />
        </View>
    );
};
