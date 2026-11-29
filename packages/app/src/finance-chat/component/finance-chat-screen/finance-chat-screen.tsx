import { logAndContinue } from '@budgie/contracts';
import * as Effect from 'effect/Effect';
import { useEffect } from 'react';
import { View } from 'react-native';

import { BottomChromeInsetProvider, ScreenChromeFrame } from '@rnw-community/react-native-screen-chrome';

import { StickyFooterBand } from '../../../@generic/component/sticky-footer-band/sticky-footer-band';
import { ScreenChromeThemeProvider } from '../../../@generic/provider/screen-chrome-theme.provider';
import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatSessionService } from '../../service/finance-chat-session.service';
import { FinanceChatFooterContent } from '../finance-chat-footer-content/finance-chat-footer-content';
import { FinanceChatHeader } from '../finance-chat-header/finance-chat-header';
import { FinanceChatLiveAnnouncer } from '../finance-chat-live-announcer/finance-chat-live-announcer';
import { FinanceChatMessageList } from '../finance-chat-message-list/finance-chat-message-list';

export const FinanceChatScreen = () => {
    const financeChatModel = useSetting('financeChatModel');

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
    }, [financeChatModel]);

    return (
        <View className="bg-surface flex-1" testID={FinanceChatSelector.Page}>
            <ScreenChromeThemeProvider>
                <BottomChromeInsetProvider>
                    <ScreenChromeFrame>
                        <FinanceChatHeader />
                        <FinanceChatMessageList />
                        <StickyFooterBand>
                            <View className="bg-surface">
                                <FinanceChatFooterContent />
                            </View>
                        </StickyFooterBand>
                        <FinanceChatLiveAnnouncer />
                    </ScreenChromeFrame>
                </BottomChromeInsetProvider>
            </ScreenChromeThemeProvider>
        </View>
    );
};
