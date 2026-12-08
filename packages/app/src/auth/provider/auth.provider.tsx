import { logAndContinue } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import * as Effect from 'effect/Effect';
import { ReactNode, useEffect, useRef, useState } from 'react';
import { AppState, AppStateStatus } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { appRuntime } from '../../@generic/runtime/app.runtime';
import { isSettingsLoadingAtom } from '../../settings/constants/settings-atoms.constant';
import { useSetting } from '../../settings/hook/use-setting.hook';
import { SiriCatalogService } from '../../siri/service/siri-catalog.service';
import { isEnableBankingAuthorizationPending } from '../../sync/utils/is-enable-banking-authorization-pending.util';
import { AuthContext, AuthContextInterface } from '../context/auth.context';
import { useBiometricAvailability } from '../hook/use-biometric-availability.hook';
import { AuthService } from '../service/auth.service';
import { hasFreshSealUnlockGrant } from '../utils/has-fresh-seal-unlock-grant.util';

interface Props {
    readonly children: ReactNode;
}

const BANK_AUTHORIZATION_LOCK_GRACE_MS = 5 * 60_000;

export const AuthProvider = ({ children }: Props) => {
    const settingsLoading = useAtomValue(isSettingsLoadingAtom);
    const { biometricKind, isSomeAvailable } = useBiometricAvailability();
    const isPinEnabled = useSetting('isPinEnabled');

    const [isUnlocked, setIsUnlocked] = useState(hasFreshSealUnlockGrant);
    const lockGraceStartedAtRef = useRef<number | null>(null);

    const effectiveIsUnlocked = isUnlocked || (!settingsLoading && !isPinEnabled);

    useEffect(() => {
        appRuntime.runFork(logAndContinue(Effect.flatMap(AuthService, authService => authService.consumeSealUnlockGrant())));
    }, []);

    useEffect(() => {
        const subscription = AppState.addEventListener('change', (nextAppState: AppStateStatus) => {
            if (nextAppState === 'active') {
                const lockGraceStartedAt = lockGraceStartedAtRef.current;
                lockGraceStartedAtRef.current = null;
                if (isPinEnabled && isDefined(lockGraceStartedAt) && Date.now() - lockGraceStartedAt > BANK_AUTHORIZATION_LOCK_GRACE_MS) {
                    setIsUnlocked(false);
                }

                return;
            }

            if (nextAppState !== 'background') {
                return;
            }

            appRuntime.runFork(logAndContinue(Effect.flatMap(SiriCatalogService, siriCatalogService => siriCatalogService.publish())));

            if (!isPinEnabled) {
                return;
            }

            if (isEnableBankingAuthorizationPending()) {
                lockGraceStartedAtRef.current ??= Date.now();
            } else {
                setIsUnlocked(false);
            }
        });

        return () => void subscription.remove();
    }, [isPinEnabled]);

    const value: AuthContextInterface = {
        isUnlocked: effectiveIsUnlocked,
        setIsUnlocked,
        biometricKind,
        isSomeAvailable,
        isPinEnabled
    };

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
