import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { CreateMenuTileContent } from '../../../transaction/components/create-menu-tile-content/create-menu-tile-content';
import { CreateTransactionMenuSelector } from '../../../transaction/components/create-transaction-menu/create-transaction-menu.selector';
import { createMenuButtonAccessibility } from '../../../transaction/utils/create-menu-button-accessibility.util';
import { useIsAskBudgieAvailable } from '../../hook/use-is-ask-budgie-available.hook';
import { useIsFinanceChatVoiceAvailable } from '../../hook/use-is-finance-chat-voice-available.hook';
import { AskBudgieVoiceButton } from '../ask-budgie-voice-button/ask-budgie-voice-button';

import type { AccessibilityActionEvent } from 'react-native';

interface Props {
    readonly onClose: () => void;
}

const HIT_SLOP = 4;
const DICTATE_ACTION = 'dictate';

export const AskBudgieMenuRow = ({ onClose }: Props) => {
    const { t } = useLingui();
    const label = t`Ask Budgie`;
    const dictateLabel = t`Voice chat`;

    const isAskBudgieAvailable = useIsAskBudgieAvailable();
    const isChatVoiceAvailable = useIsFinanceChatVoiceAvailable();

    const handlePress = () => {
        onClose();
        router.push('/finance-chat');
    };

    const handleVoicePress = () => {
        onClose();
        router.push({ pathname: '/finance-chat', params: { voice: String(Date.now()) } });
    };

    const handleAccessibilityAction = (event: AccessibilityActionEvent) => {
        if (event.nativeEvent.actionName === DICTATE_ACTION) {
            handleVoicePress();
        }
    };

    const isVoiceAvailable = isAskBudgieAvailable && isChatVoiceAvailable;
    const accessibilityActions = isVoiceAvailable ? [{ name: DICTATE_ACTION, label: dictateLabel }] : [];
    const voiceButton = isVoiceAvailable ? <AskBudgieVoiceButton label={dictateLabel} onPress={handleVoicePress} /> : null;

    return (
        <HapticPressable
            className="flex-1"
            collapsable={false}
            hitSlop={HIT_SLOP}
            onPress={handlePress}
            accessibilityActions={accessibilityActions}
            onAccessibilityAction={handleAccessibilityAction}
            testID={CreateTransactionMenuSelector.ChatButton}
            {...createMenuButtonAccessibility(label)}
        >
            <CreateMenuTileContent icon={UserIconNameEnum.Sparkles} label={label} testID={CreateTransactionMenuSelector.ChatButton}>
                {voiceButton}
            </CreateMenuTileContent>
        </HapticPressable>
    );
};
