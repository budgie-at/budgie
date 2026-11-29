import { useAtomValue } from '@effect/atom-react/Hooks';

import { financeChatMessagesAtom, financeChatPhaseAtom } from '../constant/finance-chat-atoms.constant';
import { FinanceChatPhaseEnum } from '../enum/finance-chat-phase.enum';

export const useIsLatestFinanceChatMessage = (id: string): boolean => {
    const latestId = useAtomValue(financeChatMessagesAtom, messages => messages.at(-1)?.id);
    const isAnswering = useAtomValue(financeChatPhaseAtom) === FinanceChatPhaseEnum.ANSWERING;

    return latestId === id && !isAnswering;
};
