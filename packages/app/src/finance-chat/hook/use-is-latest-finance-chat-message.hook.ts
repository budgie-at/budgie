import { FinanceChatPhaseEnum, financeChatMessagesAtom, financeChatPhaseAtom } from '@budgie/finance-chat';
import { useAtomValue } from '@effect/atom-react/Hooks';

export const useIsLatestFinanceChatMessage = (id: string): boolean => {
    const latestId = useAtomValue(financeChatMessagesAtom, messages => messages.at(-1)?.id);
    const isAnswering = useAtomValue(financeChatPhaseAtom) === FinanceChatPhaseEnum.ANSWERING;

    return latestId === id && !isAnswering;
};
