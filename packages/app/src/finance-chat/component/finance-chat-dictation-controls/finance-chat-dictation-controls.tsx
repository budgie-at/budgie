import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { ActivityIndicator, View } from 'react-native';

import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatCircleButton } from '../finance-chat-circle-button/finance-chat-circle-button';
import { FinanceChatInputToolbar } from '../finance-chat-input-toolbar/finance-chat-input-toolbar';
import { FinanceChatListeningField } from '../finance-chat-listening-field/finance-chat-listening-field';

interface Props {
    readonly isRecording: boolean;
    readonly isTranscribing: boolean;
    readonly onCancel: () => void;
    readonly onSend: () => void;
}

export const FinanceChatDictationControls = ({ isRecording, isTranscribing, onCancel, onSend }: Props) => {
    const { t } = useLingui();
    const isSendDisabled = !isRecording;

    const renderComposer = () => <FinanceChatListeningField isTranscribing={isTranscribing} />;

    const renderSend = () => (
        <View className="flex-row items-end gap-x-[8px]">
            <FinanceChatCircleButton
                icon={UserIconNameEnum.X}
                label={t`Cancel dictation`}
                onPress={onCancel}
                testID={FinanceChatSelector.Composer.CancelDictation}
            />
            {isTranscribing ? (
                <View className="h-[40px] w-[40px] items-center justify-center" accessibilityLabel={t`Writing down your question`}>
                    <ActivityIndicator size="small" colorClassName="accent-secondary-foreground" />
                </View>
            ) : (
                <FinanceChatCircleButton
                    icon={UserIconNameEnum.ArrowUp}
                    label={t`Stop and send`}
                    onPress={onSend}
                    isFilled
                    isDisabled={isSendDisabled}
                    testID={FinanceChatSelector.Composer.StopDictation}
                />
            )}
        </View>
    );

    return <FinanceChatInputToolbar renderComposer={renderComposer} renderSend={renderSend} />;
};
