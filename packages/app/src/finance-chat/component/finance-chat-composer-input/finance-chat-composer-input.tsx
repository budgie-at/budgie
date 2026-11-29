import { UserIconNameEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';

import { isNotEmptyString } from '@rnw-community/shared';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { financeChatPhaseAtom } from '../../constant/finance-chat-atoms.constant';
import { FinanceChatPhaseEnum } from '../../enum/finance-chat-phase.enum';
import { useIsFinanceChatVoiceAvailable } from '../../hook/use-is-finance-chat-voice-available.hook';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { runFinanceChatConversation } from '../../utils/run-finance-chat-conversation.util';
import { FinanceChatCircleButton } from '../finance-chat-circle-button/finance-chat-circle-button';
import { FinanceChatSendButton } from '../finance-chat-send-button/finance-chat-send-button';
import { FinanceChatStopButton } from '../finance-chat-stop-button/finance-chat-stop-button';

interface Props {
    readonly isVoiceMissed: boolean;
    readonly onTyping: () => void;
    readonly onStartDictation: () => void;
}

export const FinanceChatComposerInput = ({ isVoiceMissed, onTyping, onStartDictation }: Props) => {
    const { t } = useLingui();
    const [draft, setDraft] = useState('');
    const isAnswering = useAtomValue(financeChatPhaseAtom) === FinanceChatPhaseEnum.ANSWERING;
    const isVoiceAvailable = useIsFinanceChatVoiceAvailable();
    const question = draft.trim();
    const isSendDisabled = !isNotEmptyString(question);
    const isMicVisible = isVoiceAvailable && isSendDisabled && !isAnswering;
    const isSendVisible = !isAnswering && !isMicVisible;

    const handleDraftChange = (text: string) => {
        setDraft(text);
        onTyping();
    };

    const handleSend = () => {
        runFinanceChatConversation(service => service.ask(question));
        setDraft('');
    };

    return (
        <View className="px-5xl py-[8px]">
            {isVoiceMissed ? (
                <Text
                    accessibilityLiveRegion="polite"
                    className="text-secondary-foreground pb-[6px] text-[13px]"
                    maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
                    testID={FinanceChatSelector.VoiceMissed}
                >
                    {t`Didn’t catch that. Tap the mic to try again.`}
                </Text>
            ) : null}
            <View className="flex-row items-end gap-x-[8px]">
                <TextInput
                    accessibilityLabel={t`Message`}
                    className="text-primary max-h-[120px] min-h-[40px] flex-1 rounded-[20px] bg-surface-disc px-[14px] py-[10px] text-[16px]"
                    maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
                    multiline
                    onChangeText={handleDraftChange}
                    placeholder={t`Ask about your money`}
                    placeholderTextColorClassName="accent-secondary-foreground"
                    testID={FinanceChatSelector.Composer.Input}
                    value={draft}
                />
                {isAnswering ? <FinanceChatStopButton /> : null}
                {isMicVisible ? (
                    <FinanceChatCircleButton
                        icon={UserIconNameEnum.Mic}
                        label={t`Dictate`}
                        onPress={onStartDictation}
                        testID={FinanceChatSelector.Composer.Mic}
                    />
                ) : null}
                {isSendVisible ? <FinanceChatSendButton isDisabled={isSendDisabled} onPress={handleSend} /> : null}
            </View>
        </View>
    );
};
