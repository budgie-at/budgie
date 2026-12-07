import { FinanceChatPhaseEnum, financeChatMessagesAtom, financeChatPhaseAtom } from '@budgie/finance-chat';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';

import { appleIntelligenceAvailabilityAtom } from '../../ai/constant/apple-intelligence-availability-atom.constant';
import { isAiLanguageModelUsable } from '../../ai/utils/is-ai-language-model-usable.util';
import { useSetting } from '../../settings/hook/use-setting.hook';
import { FinanceChatReadinessEnum } from '../enum/finance-chat-readiness.enum';
import { mapFinanceChatMessagesToGifted } from '../utils/map-finance-chat-messages-to-gifted.util';

import { useFinanceChatReadiness } from './use-finance-chat-readiness.hook';

import type { FinanceGiftedMessageInterface } from '../interface/finance-gifted-message.interface';

export const useFinanceChatGiftedMessages = (): FinanceGiftedMessageInterface[] => {
    const { t } = useLingui();
    const messages = useAtomValue(financeChatMessagesAtom);
    const isAnswering = useAtomValue(financeChatPhaseAtom) === FinanceChatPhaseEnum.ANSWERING;
    const model = useSetting('aiLanguageModel');
    const appleAvailability = useAtomValue(appleIntelligenceAvailabilityAtom);
    const isReady = useFinanceChatReadiness() === FinanceChatReadinessEnum.READY;

    return mapFinanceChatMessagesToGifted(messages, {
        translate: t,
        model,
        isModelUsable: candidate => isAiLanguageModelUsable(candidate, appleAvailability),
        isReady,
        isAnswering
    });
};
