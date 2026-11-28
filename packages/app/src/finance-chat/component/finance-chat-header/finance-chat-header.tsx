import { Trans } from '@lingui/react/macro';
import { Text, View } from 'react-native';
import { useResolveClassNames } from 'uniwind';

import { ScreenChromeHeader } from '@rnw-community/react-native-screen-chrome';

import { GoBackButton } from '../../../@generic/component/go-back-button/go-back-button';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { goBackOrReplace } from '../../../@generic/utils/go-back-or-replace.util';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatNewChatButton } from '../finance-chat-new-chat-button/finance-chat-new-chat-button';

export const FinanceChatHeader = () => {
    const style = useResolveClassNames('bg-surface');

    const handleBack = () => {
        goBackOrReplace('/');
    };

    return (
        <ScreenChromeHeader style={style}>
            <View className="absolute inset-0 flex-row items-center gap-x-[8px] px-[8px]" testID={FinanceChatSelector.Header}>
                <GoBackButton onPress={handleBack} />
                <Text
                    className="text-primary flex-1 text-[17px] font-semibold"
                    accessibilityRole="header"
                    numberOfLines={1}
                    maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
                >
                    <Trans>Ask Budgie</Trans>
                </Text>
                <FinanceChatNewChatButton />
            </View>
        </ScreenChromeHeader>
    );
};
