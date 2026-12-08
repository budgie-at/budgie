import { logAndContinue } from '@budgie/contracts';
import * as Effect from 'effect/Effect';

import { appAtomRuntime } from '../../@generic/runtime/app.runtime';
import { enableAiFeatureMutation } from '../../settings/mutation/update-settings.mutation';

import { financeChatEnableChoiceAtom } from './finance-chat-enable-choice-atom.constant';

export const financeChatAutoEnableAtom = appAtomRuntime.atom(get => {
    const choice = get.once(financeChatEnableChoiceAtom);

    return choice.isAiChatEnabled || !choice.canEnableInstantly
        ? Effect.void
        : enableAiFeatureMutation('isAiChatEnabled', choice.model).pipe(logAndContinue);
});
