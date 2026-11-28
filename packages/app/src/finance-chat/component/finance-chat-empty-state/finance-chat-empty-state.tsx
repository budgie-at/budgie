import { UserIconNameEnum } from '@budgie/contracts';
import { Trans } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { Icon } from '../../../@generic/component/icon/icon';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatSuggestionList } from '../finance-chat-suggestion-list/finance-chat-suggestion-list';

export const FinanceChatEmptyState = () => (
    <View className="flex-1 items-center justify-center gap-y-[14px] px-5xl" testID={FinanceChatSelector.EmptyState}>
        <Icon icon={UserIconNameEnum.ShieldCheck} className="text-primary" size={40} />
        <Text
            className="text-primary text-center text-[22px] font-semibold"
            accessibilityRole="header"
            maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
        >
            <Trans>Ask Budgie about your money</Trans>
        </Text>
        <Text className="text-secondary-foreground text-center text-[15px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
            <Trans>Runs privately on your phone</Trans>
        </Text>
        <FinanceChatSuggestionList />
    </View>
);
