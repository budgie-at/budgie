import { UserIconNameEnum } from '@budgie/contracts';
import { Trans } from '@lingui/react/macro';
import { ScrollView, Text, View } from 'react-native';
import { useKeyboardState } from 'react-native-keyboard-controller';

import { Icon } from '../../../@generic/component/icon/icon';
import { useIsAccessibilityTextSize } from '../../../@generic/hook/use-is-accessibility-text-size.hook';
import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';
import { FINANCE_CHAT_SUGGESTIONS } from '../../constant/finance-chat-text.constant';
import { FinanceChatReadinessEnum } from '../../enum/finance-chat-readiness.enum';
import { useFinanceChatReadiness } from '../../hook/use-finance-chat-readiness.hook';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatSuggestionList } from '../finance-chat-suggestion-list/finance-chat-suggestion-list';

const SUBTITLE_CLASSNAME = 'text-secondary-foreground text-center text-[15px]';

export const FinanceChatEmptyState = () => {
    const readiness = useFinanceChatReadiness();
    const isKeyboardVisible = useKeyboardState(state => state.isVisible);
    const isChatDisabled = readiness === FinanceChatReadinessEnum.CHAT_DISABLED;
    const isReady = readiness === FinanceChatReadinessEnum.READY;
    const isAccessibilityTextSize = useIsAccessibilityTextSize();
    const isTitleHidden = isKeyboardVisible && isAccessibilityTextSize;

    return (
        <ScrollView
            className="flex-1"
            contentContainerClassName="grow items-center justify-center gap-y-[14px] px-5xl py-[16px]"
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
            nestedScrollEnabled
            testID={FinanceChatSelector.EmptyState}
        >
            {isKeyboardVisible ? null : <Icon icon={UserIconNameEnum.MessageCircle} className="text-primary" size={40} />}
            {isTitleHidden ? null : (
                <Text
                    className="text-primary text-center text-[22px] font-semibold"
                    accessibilityRole="header"
                    maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}
                >
                    <Trans>Ask Budgie about your money</Trans>
                </Text>
            )}
            {isKeyboardVisible ? null : (
                <View className="items-center gap-y-[6px]">
                    {isChatDisabled ? (
                        <Text className={SUBTITLE_CLASSNAME} maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}>
                            <Trans>Answers questions about your spending, budgets, subscriptions and balances.</Trans>
                        </Text>
                    ) : null}
                    <View className="items-center">
                        <Text className={SUBTITLE_CLASSNAME} maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}>
                            <Trans>Runs privately on your phone.</Trans>
                        </Text>
                        <Text className={SUBTITLE_CLASSNAME} maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}>
                            <Trans>Chats aren’t saved.</Trans>
                        </Text>
                    </View>
                </View>
            )}
            {isChatDisabled ? null : <FinanceChatSuggestionList descriptors={FINANCE_CHAT_SUGGESTIONS} isReady={isReady} />}
        </ScrollView>
    );
};
