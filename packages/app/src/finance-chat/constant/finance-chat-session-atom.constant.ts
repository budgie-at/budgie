import { logAndContinue } from '@budgie/contracts';
import * as Atom from 'effect/reactivity/Atom';

import { appAtomRuntime } from '../../@generic/runtime/app.runtime';
import { createLazyServiceLoader } from '../../@generic/utils/create-lazy-service-loader.util';
import { settingsAtom } from '../../settings/constants/settings-atoms.constant';

const withFinanceChatSessionService = createLazyServiceLoader(
    () => import('../service/finance-chat-session.service'),
    ({ FinanceChatSessionService }) => ({ service: FinanceChatSessionService, layer: FinanceChatSessionService.layer })
);

const aiLanguageModelAtom = Atom.map(settingsAtom, settings => settings.aiLanguageModel);

export const financeChatSessionAtom = appAtomRuntime.atom(get => {
    get(aiLanguageModelAtom);

    return withFinanceChatSessionService(session => session.open()).pipe(logAndContinue);
});
