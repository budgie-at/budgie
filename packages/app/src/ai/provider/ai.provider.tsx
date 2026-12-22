import { useAtomValue } from '@effect/atom-react/Hooks';
import * as Effect from 'effect/Effect';
import { ReactNode, useEffect } from 'react';

import { splashScreenHiddenAtom } from '../../@generic/constant/splash-screen-hidden-atom.constant';
import { appRuntime } from '../../@generic/runtime/app.runtime';
import { useSetting } from '../../settings/hook/use-setting.hook';
import { AiCoordinatorService } from '../service/ai-coordinator.service';
import { AiModelDownloadService } from '../service/ai-model-download.service';
import { getEnabledAiSubsystems } from '../utils/get-enabled-ai-subsystems.util';

interface Props {
    readonly children: ReactNode;
}

export const AiProvider = ({ children }: Props) => {
    const isSplashScreenHidden = useAtomValue(splashScreenHiddenAtom);
    const isAiEnabled = useSetting('isAiEnabled');
    const isAiVoiceInputEnabled = useSetting('isAiVoiceInputEnabled');
    const isAiSuggestionsEnabled = useSetting('isAiSuggestionsEnabled');
    const isAiTranslationsEnabled = useSetting('isAiTranslationsEnabled');
    const isAiChatEnabled = useSetting('isAiChatEnabled');
    const aiLanguageModel = useSetting('aiLanguageModel');
    const isAiWifiOnly = useSetting('isAiWifiOnly');
    const enabledSubsystems = [
        ...getEnabledAiSubsystems({
            isAiVoiceInputEnabled,
            isAiSuggestionsEnabled,
            isAiTranslationsEnabled,
            isAiChatEnabled,
            aiLanguageModel
        })
    ].join(',');

    useEffect(() => {
        if (!isSplashScreenHidden || !isAiEnabled) {
            return;
        }

        appRuntime.runFork(
            Effect.flatMap(AiModelDownloadService, aiModelDownloadService => aiModelDownloadService.setWifiOnly(isAiWifiOnly))
        );
    }, [isSplashScreenHidden, isAiEnabled, isAiWifiOnly]);

    useEffect(() => {
        if (!isSplashScreenHidden) {
            return;
        }

        appRuntime.runFork(
            Effect.flatMap(AiCoordinatorService, coordinator => coordinator.restart()).pipe(Effect.tapCause(Effect.logError))
        );
    }, [isSplashScreenHidden, isAiEnabled, isAiSuggestionsEnabled, isAiTranslationsEnabled, aiLanguageModel, enabledSubsystems]);

    useEffect(
        () => () => {
            appRuntime.runFork(
                Effect.flatMap(AiCoordinatorService, coordinator => coordinator.stop()).pipe(Effect.tapCause(Effect.logError))
            );
        },
        []
    );

    return children;
};
