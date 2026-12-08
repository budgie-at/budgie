import { useLingui } from '@lingui/react/macro';
import { useEffect, useRef } from 'react';

import { AI_LANGUAGE_MODEL_NAME } from '../../ai/constant/ai-language-model-text.constant';
import { useSetting } from '../../settings/hook/use-setting.hook';
import { FinanceChatReadinessEnum } from '../enum/finance-chat-readiness.enum';
import { announceForAccessibilityPolitely } from '../utils/announce-for-accessibility-politely.util';

import { useFinanceChatReadiness } from './use-finance-chat-readiness.hook';

export const useFinanceChatReadyAnnouncement = (): void => {
    const { t } = useLingui();
    const readiness = useFinanceChatReadiness();
    const model = useSetting('aiLanguageModel');
    const modelName = t(AI_LANGUAGE_MODEL_NAME[model]);
    const readyText = t`${modelName} is ready.`;
    const wasModelLoadingRef = useRef(false);

    useEffect(() => {
        const wasModelLoading = wasModelLoadingRef.current;

        wasModelLoadingRef.current = readiness === FinanceChatReadinessEnum.MODEL_LOADING;

        if (wasModelLoading && readiness === FinanceChatReadinessEnum.READY) {
            announceForAccessibilityPolitely(readyText);
        }
    }, [readiness, readyText]);
};
