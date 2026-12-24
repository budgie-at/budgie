import { useAtomValue } from '@effect/atom-react/Hooks';
import * as Effect from 'effect/Effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';

import { appAtomRuntime } from '../../@generic/runtime/app.runtime';
import { BiometricTypesInterface } from '../interface/biometric-types.interface';
import { AuthService } from '../service/auth.service';

const biometricAvailabilityAtom = Atom.keepAlive(
    appAtomRuntime.atom(Effect.flatMap(AuthService, authService => authService.getBiometricTypes()))
);

const LOADING_BIOMETRIC_AVAILABILITY: BiometricTypesInterface = {
    biometricKind: null,
    isSomeAvailable: false
};

export const useBiometricAvailability = () => {
    const result = useAtomValue(biometricAvailabilityAtom);

    return {
        ...AsyncResult.getOrElse(result, () => LOADING_BIOMETRIC_AVAILABILITY),
        isPending: AsyncResult.isInitial(result)
    };
};
