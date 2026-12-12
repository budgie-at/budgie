import { UserIconNameEnum, logAndContinue } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { Redirect } from 'expo-router';
import { useState } from 'react';

import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import { GroupedListIcon } from '../../../@generic/component/grouped-list-icon/grouped-list-icon';
import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { GroupedListSwitchRow } from '../../../@generic/component/grouped-list-switch-row/grouped-list-switch-row';
import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { toastOnFailure } from '../../../@generic/utils/toast-on-failure.util';
import { BIOMETRIC_KIND_ICON } from '../../../auth/constant/biometric-kind-icon.constant';
import { BiometricKindEnum } from '../../../auth/enum/biometric-kind.enum';
import { useBiometricAvailability } from '../../../auth/hook/use-biometric-availability.hook';
import { useBiometricEnableLabel } from '../../../auth/hook/use-biometric-enable-label.hook';
import { AuthService } from '../../../auth/service/auth.service';
import { ONBOARDING_STEP_ORDER } from '../../constant/onboarding-step-order.constant';
import { ONBOARDING_STEP_ROUTE } from '../../constant/onboarding-step-route.constant';
import { useOnboardingDraftContext } from '../../context/onboarding-draft.context';
import { OnboardingFileLockEnum } from '../../enum/onboarding-file-lock.enum';
import { OnboardingStepEnum } from '../../enum/onboarding-step.enum';
import { useOnboardingNavigation } from '../../hook/use-onboarding-navigation.hook';
import { OnboardingService } from '../../service/onboarding.service';
import { OnboardingSealFooter } from '../onboarding-seal-footer/onboarding-seal-footer';
import { OnboardingStepIntro } from '../onboarding-step-intro/onboarding-step-intro';
import { OnboardingStepLayout } from '../onboarding-step-layout/onboarding-step-layout';
import { OnboardingStepScroll } from '../onboarding-step-scroll/onboarding-step-scroll';

import { OnboardingSealSelector } from './onboarding-seal.selector';

export const OnboardingSeal = () => {
    const { t } = useLingui();

    const [isBiometricEnabled, setIsBiometricEnabled] = useState(false);
    const [isSealing, setIsSealing] = useState(false);

    const { pin, accountDraft } = useOnboardingDraftContext();
    const { goBack } = useOnboardingNavigation();
    const { isSomeAvailable, biometricKind, isPending: isBiometricPending } = useBiometricAvailability();
    const biometricLabel = useBiometricEnableLabel();

    const handleBiometricChange = (isEnabled: boolean) => {
        if (isSealing || isBiometricPending) {
            return;
        }

        if (!isEnabled) {
            setIsBiometricEnabled(false);

            return;
        }

        appRuntime.runFork(
            logAndContinue(
                Effect.flatMap(AuthService, authService => authService.authenticateWithBiometrics()).pipe(
                    Effect.tap(isAuthenticated => Effect.sync(() => void setIsBiometricEnabled(isAuthenticated)))
                )
            )
        );
    };

    const handleSeal = () => {
        if (!isNotEmptyString(pin) || isBiometricPending || isSealing) {
            return;
        }

        setIsSealing(true);
        appRuntime.runFork(
            logAndContinue(
                Effect.gen(function* () {
                    let nextStep = isDefined(accountDraft) ? OnboardingStepEnum.SEALED : OnboardingStepEnum.ACCOUNTS;

                    if (isNotEmptyArray(accountDraft)) {
                        yield* Effect.flatMap(OnboardingService, service => service.provisionAccounts(accountDraft));
                        nextStep = OnboardingStepEnum.BALANCES;
                    }

                    const authService = yield* AuthService;
                    yield* authService.sealOnboarding(pin, isBiometricEnabled, ONBOARDING_STEP_ORDER.indexOf(nextStep));
                }).pipe(
                    toastOnFailure(t`Could not set your Budgie PIN`),
                    Effect.tapCause(() => Effect.sync(() => void setIsSealing(false)))
                )
            )
        );
    };

    if (!isNotEmptyString(pin)) {
        return <Redirect href={ONBOARDING_STEP_ROUTE[OnboardingStepEnum.PIN]} />;
    }

    const biometricIcon = BIOMETRIC_KIND_ICON[biometricKind ?? BiometricKindEnum.BIOMETRICS];
    const biometricFooter = isSomeAvailable ? t`You’ll still need the PIN after a restart.` : null;

    return (
        <OnboardingStepLayout
            step={OnboardingStepEnum.SEAL}
            fileState={t`PINs match`}
            fileLock={OnboardingFileLockEnum.OPEN}
            footer={<OnboardingSealFooter isSealing={isSealing} isPending={isBiometricPending} onSeal={handleSeal} onBack={goBack} />}
        >
            <OnboardingStepScroll>
                <OnboardingStepIntro
                    icon={UserIconNameEnum.KeyRound}
                    title={t`Keep your PIN safe`}
                    description={t`Budgie can’t reset your PIN. If you forget it, you’ll lose access to your encrypted entries.`}
                />

                <GroupedListSection footer={biometricFooter}>
                    <GroupedListRow
                        left={<GroupedListIcon icon={UserIconNameEnum.NotebookPen} />}
                        title={t`Save your PIN somewhere private`}
                        subtitle={t`A password manager is a good place to keep it.`}
                    />

                    {isSomeAvailable ? (
                        <GroupedListSwitchRow
                            left={<GroupedListIcon icon={biometricIcon} />}
                            title={biometricLabel}
                            subtitle=""
                            value={isBiometricEnabled}
                            switchTestID={OnboardingSealSelector.BiometricSwitch}
                            onChange={handleBiometricChange}
                        />
                    ) : null}
                </GroupedListSection>
            </OnboardingStepScroll>
        </OnboardingStepLayout>
    );
};
