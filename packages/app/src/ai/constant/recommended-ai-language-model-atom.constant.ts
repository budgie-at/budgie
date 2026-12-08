import * as Atom from 'effect/reactivity/Atom';

import { recommendAiLanguageModel } from '../utils/recommend-ai-language-model.util';

import { appleIntelligenceAvailabilityAtom } from './apple-intelligence-availability-atom.constant';

export const recommendedAiLanguageModelAtom = Atom.keepAlive(Atom.map(appleIntelligenceAvailabilityAtom, recommendAiLanguageModel));
