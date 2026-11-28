import * as Atom from 'effect/reactivity/Atom';

import { recommendFinanceChatModel } from '../utils/recommend-finance-chat-model.util';

import { financeChatAppleAvailabilityAtom } from './finance-chat-apple-availability-atom.constant';

export const financeChatRecommendedModelAtom = Atom.keepAlive(Atom.map(financeChatAppleAvailabilityAtom, recommendFinanceChatModel));
