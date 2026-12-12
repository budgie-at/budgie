import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';

import { appAtomRuntime } from '../../@generic/runtime/app.runtime';
import { ONBOARDING_ACCOUNT_OPTIONS } from '../constant/onboarding-account-options.constant';
import { OnboardingService } from '../service/onboarding.service';

const initialDraftAtom = appAtomRuntime.atom(
    Effect.flatMap(OnboardingService, service => service.readAccountDraft()).pipe(Effect.tapCause(Effect.logError))
);

export const useInitialOnboardingDraft = () => {
    const { t } = useLingui();
    const initialDraft = useAtomValue(initialDraftAtom);
    const types = AsyncResult.getOrElse(initialDraft, () => null);
    const options = ONBOARDING_ACCOUNT_OPTIONS.filter(option => types?.includes(option.type));
    const restoredDraft = options.length === types?.length ? options.map(option => ({ ...option, title: t(option.title) })) : null;

    return { restoredDraft, isLoading: AsyncResult.isInitial(initialDraft) };
};
