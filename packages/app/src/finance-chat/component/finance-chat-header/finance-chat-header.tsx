import { View } from 'react-native';
import { useResolveClassNames } from 'uniwind';

import { ScreenChromeHeader } from '@rnw-community/react-native-screen-chrome';

import { GoBackButton } from '../../../@generic/component/go-back-button/go-back-button';
import { goBackOrReplace } from '../../../@generic/utils/go-back-or-replace.util';
import { FinanceChatHeaderTitle } from '../finance-chat-header-title/finance-chat-header-title';
import { FinanceChatNewChatButton } from '../finance-chat-new-chat-button/finance-chat-new-chat-button';

export const FinanceChatHeader = () => {
    const style = useResolveClassNames('bg-surface');

    const handleBack = () => {
        goBackOrReplace('/');
    };

    return (
        <ScreenChromeHeader inFlow style={style}>
            <GoBackButton onPress={handleBack} />
            <View className="min-w-0 flex-1 items-center justify-center px-md">
                <FinanceChatHeaderTitle />
            </View>
            <View className="min-w-[44px]">
                <FinanceChatNewChatButton />
            </View>
        </ScreenChromeHeader>
    );
};
