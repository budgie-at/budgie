import * as Atom from 'effect/reactivity/Atom';

import { FinanceChatPhaseEnum } from '../enum/finance-chat-phase.enum';

import type { FinanceChatToolEnum } from '../../engine/enum/finance-chat-tool.enum';
import type { FinanceInsightKindEnum } from '../../engine/enum/finance-insight-kind.enum';
import type { FinanceChatMessage } from '../type/finance-chat-message.type';

export const financeChatMessagesAtom = Atom.keepAlive(Atom.make<readonly FinanceChatMessage[]>([]));

export const financeChatPhaseAtom = Atom.keepAlive(Atom.make<FinanceChatPhaseEnum>(FinanceChatPhaseEnum.IDLE));

export const financeChatLiveToolAtom = Atom.keepAlive(Atom.make<FinanceChatToolEnum | null>(null));

export const financeChatLiveInsightKindAtom = Atom.keepAlive(Atom.make<FinanceInsightKindEnum | null>(null));

export const financeChatLiveTextAtom = Atom.keepAlive(Atom.make(''));
