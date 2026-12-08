import { UserIconNameEnum } from '@budgie/contracts';
import { FinanceChatPhaseEnum, financeChatPhaseAtom } from '@budgie/finance-chat';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { ActivityIndicator, View } from 'react-native';
import { Send } from 'react-native-gifted-chat';

import { isNotEmptyString } from '@rnw-community/shared';

import { Icon } from '../../../@generic/component/icon/icon';
import { LoadingContent } from '../../../@generic/component/loading-content/loading-content';
import { cn } from '../../../@generic/utils/cn.util';
import { AI_LANGUAGE_MODEL_NAME } from '../../../ai/constant/ai-language-model-text.constant';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { FINANCE_CHAT_CIRCLE_BUTTON_HIT_SLOP } from '../../constant/finance-chat-circle-button-hit-slop.constant';
import { FinanceChatReadinessEnum } from '../../enum/finance-chat-readiness.enum';
import { useFinanceChatReadiness } from '../../hook/use-finance-chat-readiness.hook';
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

const ENABLED_SEND_CLASS_NAMES = { discClassName: 'bg-primary', arrowClassName: 'text-primary-reverse' };
const DISABLED_SEND_CLASS_NAMES = { discClassName: 'bg-surface-disc', arrowClassName: 'text-secondary-foreground opacity-60' };

export const FinanceChatComposerSend = ({ sendProps, onStartDictation }: Props) => {
    const { t } = useLingui();
    const isAnswering = useAtomValue(financeChatPhaseAtom) === FinanceChatPhaseEnum.ANSWERING;
    const isVoiceAvailable = useIsFinanceChatVoiceAvailable();
    const readiness = useFinanceChatReadiness();
    const model = useSetting('aiLanguageModel');
    const isModelLoading = readiness === FinanceChatReadinessEnum.MODEL_LOADING;
    const modelName = t(AI_LANGUAGE_MODEL_NAME[model]);
    const isSendDisabled = readiness !== FinanceChatReadinessEnum.READY || !isNotEmptyString(sendProps.text?.trim());
    const sendClassNames = isSendDisabled ? DISABLED_SEND_CLASS_NAMES : ENABLED_SEND_CLASS_NAMES;
    const sendButtonProps = {
        hitSlop: FINANCE_CHAT_CIRCLE_BUTTON_HIT_SLOP,
        accessibilityLabel: isModelLoading ? t`Getting ${modelName} ready…` : t`Send`,
        accessibilityState: { disabled: isSendDisabled, busy: isModelLoading },
        enabled: !isSendDisabled,
        testID: FinanceChatSelector.Composer.Send
    };

    if (isAnswering) {
        return <FinanceChatStopButton />;
    }

    if (readiness === FinanceChatReadinessEnum.READY && isSendDisabled && isVoiceAvailable) {
        return (
            <FinanceChatCircleButton label={t`Dictate`} onPress={onStartDictation} testID={FinanceChatSelector.Composer.Mic}>
                <Icon icon={UserIconNameEnum.Mic} className="text-primary" size={20} />
            </FinanceChatCircleButton>
        );
    }

    return (
        <Send {...sendProps} isSendButtonAlwaysVisible sendButtonProps={sendButtonProps}>
            <LoadingContent
                isLoading={isModelLoading}
                loadingIndicator={
                    <View className="absolute inset-0 items-center justify-center rounded-full bg-surface-disc">
                        <ActivityIndicator size="small" colorClassName="accent-secondary-foreground" />
                    </View>
                }
            >
                <View className={cn('h-[40px] w-[40px] items-center justify-center rounded-full', sendClassNames.discClassName)}>
                    <Icon icon={UserIconNameEnum.ArrowUp} className={sendClassNames.arrowClassName} size={20} />
                </View>
            </LoadingContent>
        </Send>
    );
};
