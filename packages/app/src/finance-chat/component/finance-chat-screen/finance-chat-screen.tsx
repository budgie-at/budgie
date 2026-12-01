import { logAndContinue } from '@budgie/contracts';
import * as Effect from 'effect/Effect';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import { ScreenChromeFrame } from '@rnw-community/react-native-screen-chrome';

import { ScreenChromeThemeProvider } from '../../../@generic/provider/screen-chrome-theme.provider';
import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatSessionService } from '../../service/finance-chat-session.service';
import { FinanceChatHeader } from '../finance-chat-header/finance-chat-header';
import { FinanceChatLiveAnnouncer } from '../finance-chat-live-announcer/finance-chat-live-announcer';
import { FinanceChatModelBanner } from '../finance-chat-model-banner/finance-chat-model-banner';
import { FinanceChatView } from '../finance-chat-view/finance-chat-view';

import type { LayoutChangeEvent } from 'react-native';

export const FinanceChatScreen = () => {
    const aiLanguageModel = useSetting('aiLanguageModel');
    const [headerHeight, setHeaderHeight] = useState(0);

    const handleHeaderLayout = useCallback((event: LayoutChangeEvent) => {
        setHeaderHeight(event.nativeEvent.layout.height);
    }, []);

    useEffect(() => {
        const fiber = appRuntime.runFork(
            Effect.gen(function* () {
                const session = yield* FinanceChatSessionService;

                yield* session.open();

                return yield* Effect.never;
            }).pipe(Effect.scoped, logAndContinue)
        );

        return () => {
            fiber.interruptUnsafe();
        };
    }, [aiLanguageModel]);

    return (
        <View className="bg-surface flex-1" testID={FinanceChatSelector.Page}>
            <ScreenChromeThemeProvider>
                <ScreenChromeFrame>
                    <View onLayout={handleHeaderLayout}>
                        <FinanceChatHeader />
                    </View>
                    <FinanceChatModelBanner />
                    <View className="flex-1">
                        <FinanceChatView headerHeight={headerHeight} />
                    </View>
                    <FinanceChatLiveAnnouncer />
                </ScreenChromeFrame>
            </ScreenChromeThemeProvider>
        </View>
    );
};
