import { AiLanguageModelEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';

import { delayedFlagAtom } from '../../@generic/constant/delayed-flag-atom.constant';
import { useSetting } from '../../settings/hook/use-setting.hook';
import { FINANCE_CHAT_STILL_THINKING_LITE_MESSAGE, FINANCE_CHAT_STILL_THINKING_MESSAGE } from '../constant/finance-chat-text.constant';

const SLOW_ANSWER_MS = 10_000;

export const useFinanceChatWaitingText = (initialText: string): string => {
    const { t } = useLingui();
    const model = useSetting('aiLanguageModel');
    const isSlow = useAtomValue(delayedFlagAtom([true, SLOW_ANSWER_MS]));
    const slowMessage =
        model === AiLanguageModelEnum.QWEN_1_7B ? FINANCE_CHAT_STILL_THINKING_LITE_MESSAGE : FINANCE_CHAT_STILL_THINKING_MESSAGE;

    return isSlow ? t(slowMessage) : initialText;
};
