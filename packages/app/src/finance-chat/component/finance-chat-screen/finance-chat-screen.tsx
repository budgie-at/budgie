import { useAtomMount } from '@effect/atom-react/Hooks';
import { useState } from 'react';
import { View } from 'react-native';

import { ScreenChromeFrame } from '@rnw-community/react-native-screen-chrome';

import { ScreenChromeThemeProvider } from '../../../@generic/provider/screen-chrome-theme.provider';
import { financeChatSessionAtom } from '../../constant/finance-chat-session-atom.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatHeader } from '../finance-chat-header/finance-chat-header';
import { FinanceChatLiveAnnouncer } from '../finance-chat-live-announcer/finance-chat-live-announcer';
import { FinanceChatModelBanner } from '../finance-chat-model-banner/finance-chat-model-banner';
import { FinanceChatView } from '../finance-chat-view/finance-chat-view';

import type { LayoutChangeEvent } from 'react-native';

export const FinanceChatScreen = () => {
    const [contentTopOffset, setContentTopOffset] = useState(0);

    useAtomMount(financeChatSessionAtom);

    const handleContentLayout = (event: LayoutChangeEvent) => {
        setContentTopOffset(event.nativeEvent.layout.y);
    };

    return (
        <View className="bg-surface flex-1" testID={FinanceChatSelector.Page}>
            <ScreenChromeThemeProvider>
                <ScreenChromeFrame>
                    <FinanceChatHeader />
                    <FinanceChatModelBanner />
                    <View className="flex-1" onLayout={handleContentLayout}>
                        <FinanceChatView contentTopOffset={contentTopOffset} />
                    </View>
                    <FinanceChatLiveAnnouncer />
                </ScreenChromeFrame>
            </ScreenChromeThemeProvider>
        </View>
    );
};
