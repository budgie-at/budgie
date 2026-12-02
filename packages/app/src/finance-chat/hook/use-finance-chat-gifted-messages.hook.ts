import { FinanceChatPhaseEnum, financeChatMessagesAtom, financeChatPhaseAtom } from '@budgie/finance-chat';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';

import { useSetting } from '../../settings/hook/use-setting.hook';
import { financeChatAppleAvailabilityAtom } from '../constant/finance-chat-apple-availability-atom.constant';
import { FinanceChatReadinessEnum } from '../enum/finance-chat-readiness.enum';
import { isFinanceChatModelUsable } from '../utils/is-finance-chat-model-usable.util';
import { mapFinanceChatMessagesToGifted } from '../utils/map-finance-chat-messages-to-gifted.util';

import { useFinanceChatReadiness } from './use-finance-chat-readiness.hook';

import type { FinanceGiftedMessageInterface } from '../interface/finance-gifted-message.interface';

export const useFinanceChatGiftedMessages = (): FinanceGiftedMessageInterface[] => {
    const { t } = useLingui();
    const messages = useAtomValue(financeChatMessagesAtom);
    const isAnswering = useAtomValue(financeChatPhaseAtom) === FinanceChatPhaseEnum.ANSWERING;
    const model = useSetting('aiLanguageModel');
    const appleAvailability = useAtomValue(financeChatAppleAvailabilityAtom);
    const isReady = useFinanceChatReadiness() === FinanceChatReadinessEnum.READY;

    return mapFinanceChatMessagesToGifted(messages, {
        translate: t,
        model,
        isModelUsable: candidate => isFinanceChatModelUsable(candidate, appleAvailability),
        isReady,
        isAnswering
    });
};
