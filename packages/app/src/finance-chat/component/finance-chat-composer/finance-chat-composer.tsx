import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { useState } from 'react';
import { TextInput, View } from 'react-native';

import { isNotEmptyString } from '@rnw-community/shared';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { financeChatPhaseAtom } from '../../constant/finance-chat-atoms.constant';
import { FinanceChatPhaseEnum } from '../../enum/finance-chat-phase.enum';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { runFinanceChatConversation } from '../../utils/run-finance-chat-conversation.util';
import { FinanceChatMicButton } from '../finance-chat-mic-button/finance-chat-mic-button';
import { FinanceChatSendButton } from '../finance-chat-send-button/finance-chat-send-button';
import { FinanceChatStopButton } from '../finance-chat-stop-button/finance-chat-stop-button';

export const FinanceChatComposer = () => {
    const { t } = useLingui();
    const [draft, setDraft] = useState('');
    const isAnswering = useAtomValue(financeChatPhaseAtom) === FinanceChatPhaseEnum.ANSWERING;
    const question = draft.trim();
    const isSendDisabled = !isNotEmptyString(question);

    const handleSend = () => {
        runFinanceChatConversation(service => service.ask(question));
        setDraft('');
    };

    return (
        <View className="flex-row items-end gap-x-[8px] px-5xl py-[8px]">
            <TextInput
                accessibilityLabel={t`Message`}
                className="text-primary max-h-[120px] min-h-[40px] flex-1 rounded-[20px] bg-surface-disc px-[14px] py-[10px] text-[16px]"
                maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
                multiline
                onChangeText={setDraft}
                placeholder={t`Ask about your money`}
                placeholderTextColorClassName="accent-secondary-foreground"
                testID={FinanceChatSelector.Composer.Input}
                value={draft}
            />
            <FinanceChatMicButton />
            {isAnswering ? <FinanceChatStopButton /> : <FinanceChatSendButton isDisabled={isSendDisabled} onPress={handleSend} />}
        </View>
    );
};
