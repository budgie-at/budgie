import { logAndContinue } from '@budgie/contracts';
import * as Effect from 'effect/Effect';
import * as Atom from 'effect/reactivity/Atom';

import { appAtomRuntime } from '../../@generic/runtime/app.runtime';
import { settingsAtom } from '../../settings/constants/settings-atoms.constant';
import { FinanceChatSessionService } from '../service/finance-chat-session.service';

const aiLanguageModelAtom = Atom.map(settingsAtom, settings => settings.aiLanguageModel);

export const financeChatSessionAtom = appAtomRuntime.atom(get => {
    get(aiLanguageModelAtom);

    return Effect.flatMap(FinanceChatSessionService, session => session.open()).pipe(logAndContinue);
});
