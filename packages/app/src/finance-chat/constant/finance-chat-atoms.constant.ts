import * as Atom from 'effect/reactivity/Atom';

import { FinanceChatPhaseEnum } from '../enum/finance-chat-phase.enum';

import type { FinanceChatMessage } from '../type/finance-chat-message.type';
import type { FinanceChatToolEnum } from '@budgie/ai';

export const financeChatMessagesAtom = Atom.keepAlive(Atom.make<readonly FinanceChatMessage[]>([]));

export const financeChatPhaseAtom = Atom.keepAlive(Atom.make<FinanceChatPhaseEnum>(FinanceChatPhaseEnum.IDLE));

export const financeChatLiveToolAtom = Atom.keepAlive(Atom.make<FinanceChatToolEnum | null>(null));

export const financeChatLiveTextAtom = Atom.keepAlive(Atom.make(''));
