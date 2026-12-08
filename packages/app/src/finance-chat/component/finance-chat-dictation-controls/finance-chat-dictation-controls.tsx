import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { ActivityIndicator, View } from 'react-native';

import { Icon } from '../../../@generic/component/icon/icon';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatCircleButton } from '../finance-chat-circle-button/finance-chat-circle-button';
import { FinanceChatInputToolbar } from '../finance-chat-input-toolbar/finance-chat-input-toolbar';
import { FinanceChatListeningField } from '../finance-chat-listening-field/finance-chat-listening-field';

interface Props {
    readonly isRecording: boolean;
    readonly isTranscribing: boolean;
    readonly audioLevel: number;
    readonly liveText: string;
    readonly onCancel: () => void;
    readonly onSend: () => void;
}

export const FinanceChatDictationControls = ({ isRecording, isTranscribing, audioLevel, liveText, onCancel, onSend }: Props) => {
    const { t } = useLingui();
    const isSendDisabled = !isRecording;

    const renderComposer = () => (
        <View className="flex-1 flex-row items-center gap-x-[8px]">
            <FinanceChatCircleButton label={t`Cancel dictation`} onPress={onCancel} testID={FinanceChatSelector.Composer.CancelDictation}>
                <Icon icon={UserIconNameEnum.X} className="text-primary" size={20} />
            </FinanceChatCircleButton>
            <FinanceChatListeningField isTranscribing={isTranscribing} audioLevel={audioLevel} liveText={liveText} />
        </View>
    );

    const renderSend = () =>
        isTranscribing ? (
            <View
                className="h-[40px] w-[40px] items-center justify-center rounded-full bg-surface-disc"
                accessibilityLabel={t`Transcribing…`}
            >
                <ActivityIndicator size="small" colorClassName="accent-secondary-foreground" />
            </View>
        ) : (
            <FinanceChatCircleButton
                label={t`Stop and send`}
                onPress={onSend}
                isFilled
                isDisabled={isSendDisabled}
                testID={FinanceChatSelector.Composer.StopDictation}
            >
                <Icon icon={UserIconNameEnum.ArrowUp} className="text-primary-reverse" size={20} />
            </FinanceChatCircleButton>
        );

    return <FinanceChatInputToolbar renderComposer={renderComposer} renderSend={renderSend} />;
};
