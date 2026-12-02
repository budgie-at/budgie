import { useAtomValue } from '@effect/atom-react/Hooks';
import { View } from 'react-native';
import { useKeyboardState } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isDefined } from '@rnw-community/shared';

import { delayedFlagAtom } from '../../../@generic/constant/delayed-flag-atom.constant';
import { FinanceChatReadinessEnum } from '../../enum/finance-chat-readiness.enum';
import { useFinanceChatReadiness } from '../../hook/use-finance-chat-readiness.hook';
import { FinanceChatAppleUnavailableCard } from '../finance-chat-apple-unavailable-card/finance-chat-apple-unavailable-card';
import { FinanceChatComposerFooter } from '../finance-chat-composer-footer/finance-chat-composer-footer';
import { FinanceChatDownloadCard } from '../finance-chat-download-card/finance-chat-download-card';
import { FinanceChatEnableCard } from '../finance-chat-enable-card/finance-chat-enable-card';
import { FinanceChatModelErrorCard } from '../finance-chat-model-error-card/finance-chat-model-error-card';

import type { FinanceGiftedMessageInterface } from '../../interface/finance-gifted-message.interface';
import type { ComponentType } from 'react';
import type { InputToolbarProps } from 'react-native-gifted-chat';

interface Props {
    readonly toolbarProps: InputToolbarProps<FinanceGiftedMessageInterface>;
}

const CARD_BY_READINESS: Partial<Record<FinanceChatReadinessEnum, ComponentType>> = {
    [FinanceChatReadinessEnum.CHAT_DISABLED]: FinanceChatEnableCard,
    [FinanceChatReadinessEnum.MODEL_NOT_DOWNLOADED]: FinanceChatDownloadCard,
    [FinanceChatReadinessEnum.MODEL_DOWNLOADING]: FinanceChatDownloadCard,
    [FinanceChatReadinessEnum.MODEL_ERROR]: FinanceChatModelErrorCard,
    [FinanceChatReadinessEnum.APPLE_UNAVAILABLE]: FinanceChatAppleUnavailableCard
};

const APPLE_UNAVAILABLE_GRACE_MS = 1500;

export const FinanceChatFooterContent = ({ toolbarProps }: Props) => {
    const insets = useSafeAreaInsets();
    const isKeyboardVisible = useKeyboardState(state => state.isVisible);
    const readiness = useFinanceChatReadiness();
    const isAppleUnavailable = readiness === FinanceChatReadinessEnum.APPLE_UNAVAILABLE;
    const isAppleUnavailableSettled = useAtomValue(delayedFlagAtom([isAppleUnavailable, APPLE_UNAVAILABLE_GRACE_MS]));
    const visibleReadiness = isAppleUnavailable && !isAppleUnavailableSettled ? FinanceChatReadinessEnum.READY : readiness;
    const containerStyle = { paddingBottom: isKeyboardVisible ? 0 : insets.bottom };
    const Card = CARD_BY_READINESS[visibleReadiness];

    return (
        <View className="bg-surface" style={containerStyle}>
            {isDefined(Card) ? <Card /> : <FinanceChatComposerFooter toolbarProps={toolbarProps} />}
        </View>
    );
};
