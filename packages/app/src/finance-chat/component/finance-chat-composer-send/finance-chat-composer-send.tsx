import { UserIconNameEnum } from '@budgie/contracts';
import { FinanceChatPhaseEnum, financeChatPhaseAtom } from '@budgie/finance-chat';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { View } from 'react-native';
import { Send } from 'react-native-gifted-chat';

import { isNotEmptyString } from '@rnw-community/shared';

import { Icon } from '../../../@generic/component/icon/icon';
import { cn } from '../../../@generic/utils/cn.util';
import { useIsFinanceChatVoiceAvailable } from '../../hook/use-is-finance-chat-voice-available.hook';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatCircleButton } from '../finance-chat-circle-button/finance-chat-circle-button';
import { FinanceChatStopButton } from '../finance-chat-stop-button/finance-chat-stop-button';

import type { FinanceGiftedMessageInterface } from '../../interface/finance-gifted-message.interface';
import type { SendProps } from 'react-native-gifted-chat';

interface Props {
    readonly sendProps: SendProps<FinanceGiftedMessageInterface>;
    readonly onStartDictation: () => void;
}

export const FinanceChatComposerSend = ({ sendProps, onStartDictation }: Props) => {
    const { t } = useLingui();
    const isAnswering = useAtomValue(financeChatPhaseAtom) === FinanceChatPhaseEnum.ANSWERING;
    const isVoiceAvailable = useIsFinanceChatVoiceAvailable();
    const isSendDisabled = !isNotEmptyString(sendProps.text?.trim());
    const sendButtonProps = {
        accessibilityLabel: t`Send`,
        accessibilityState: { disabled: isSendDisabled },
        enabled: !isSendDisabled,
        testID: FinanceChatSelector.Composer.Send
    };

    if (isAnswering) {
        return <FinanceChatStopButton />;
    }

    if (isSendDisabled && isVoiceAvailable) {
        return (
            <FinanceChatCircleButton
                icon={UserIconNameEnum.Mic}
                label={t`Dictate`}
                onPress={onStartDictation}
                testID={FinanceChatSelector.Composer.Mic}
            />
        );
    }

    return (
        <Send {...sendProps} isSendButtonAlwaysVisible sendButtonProps={sendButtonProps}>
            <View className={cn('h-[40px] w-[40px] items-center justify-center rounded-full bg-primary', isSendDisabled && 'opacity-40')}>
                <Icon icon={UserIconNameEnum.ArrowUp} className="text-primary-reverse" size={20} />
            </View>
        </Send>
    );
};
