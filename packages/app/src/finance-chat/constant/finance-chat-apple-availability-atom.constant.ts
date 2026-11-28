import { ChatModelUnavailableReasonEnum } from '@budgie/ai';
import * as Atom from 'effect/reactivity/Atom';

import type { FinanceChatAppleAvailabilityInterface } from '../interface/finance-chat-apple-availability.interface';

export const financeChatAppleAvailabilityAtom = Atom.keepAlive(
    Atom.make<FinanceChatAppleAvailabilityInterface>({
        isAvailable: false,
        isLanguageSupported: false,
        reason: ChatModelUnavailableReasonEnum.PLATFORM
    })
);
