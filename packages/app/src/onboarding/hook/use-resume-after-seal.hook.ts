import { useAtomRefresh, useAtomValue } from '@effect/atom-react/Hooks';
import * as Effect from 'effect/Effect';

import { appAtomRuntime } from '../../@generic/runtime/app.runtime';
import { OnboardingService } from '../service/onboarding.service';

const resumeAtom = appAtomRuntime.atom(
    Effect.flatMap(OnboardingService, service => service.resumeAfterSeal()).pipe(Effect.tapCause(Effect.logError))
);

export const useResumeAfterSeal = () => {
    const result = useAtomValue(resumeAtom);
    const retry = useAtomRefresh(resumeAtom);

    return { result, retry };
};
