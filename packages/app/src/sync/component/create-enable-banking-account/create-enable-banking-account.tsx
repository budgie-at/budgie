import { EnableBankingSyncService, SyncHistoryDepthEnum } from '@budgie/sync';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { router } from 'expo-router';
import { useEffect, useEffectEvent, useState } from 'react';
import Toast from 'react-native-toast-message';

import { isDefined, isEmptyArray } from '@rnw-community/shared';

import { PillButton } from '../../../@generic/component/pill-button/pill-button';
import { appAtomRegistry } from '../../../@generic/constant/app-atom-registry.constant';
import { useRunWhenFocused } from '../../../@generic/hook/use-run-when-focused.hook';
import { useSingleFlight } from '../../../@generic/hook/use-single-flight.hook';
import { enableBankingCallbackUrlAtom } from '../../constant/enable-banking-callback-url-atom.constant';
import { EnableBankingSetupErrorReasonEnum } from '../../enum/enable-banking-setup-error-reason.enum';
import { EnableBankingSetupStepEnum } from '../../enum/enable-banking-setup-step.enum';
import { EnableBankingSetupError } from '../../error/enable-banking-setup.error';
import { useEnableBankingBankLoading } from '../../hook/use-enable-banking-bank-loading.hook';
import { useEnableBankingCallback } from '../../hook/use-enable-banking-callback.hook';
import { useEnableBankingKeyState } from '../../hook/use-enable-banking-key-state.hook';
import { useSyncAccountSetupFlow } from '../../hook/use-sync-account-setup-flow.hook';
import { EnableBankingConnectionService } from '../../service/enable-banking-connection.service';
import { getDeviceRegionCode } from '../../utils/get-device-region-code.util';
import { EnableBankingAccountsStep } from '../enable-banking-accounts-step/enable-banking-accounts-step';
import { EnableBankingBankStep } from '../enable-banking-bank-step/enable-banking-bank-step';
import { EnableBankingChangeKeyRow } from '../enable-banking-change-key-row/enable-banking-change-key-row';
import { EnableBankingConnectAccountStep } from '../enable-banking-connect-account-step/enable-banking-connect-account-step';
import { EnableBankingKeyStep } from '../enable-banking-key-step/enable-banking-key-step';
import { EnableBankingSetupGuide } from '../enable-banking-setup-guide/enable-banking-setup-guide';
import { EnableBankingWaitingStep } from '../enable-banking-waiting-step/enable-banking-waiting-step';
import { SyncHistoryStep } from '../sync-history-step/sync-history-step';
import { SyncSetupPage } from '../sync-setup-page/sync-setup-page';

import { CreateEnableBankingAccountSelector } from './create-enable-banking-account.selector';

import type { AppServices } from '../../../@generic/runtime/app.runtime';
import type { EnableBankingAuthorizationInterface } from '../../interface/enable-banking-authorization.interface';
import type { EnableBankingBankInterface } from '@budgie/sync';
import type { ReactNode } from 'react';

interface Props {
    readonly connectAccountId: number | null;
    readonly preselectedBankName: string | null;
    readonly preselectedCountry: string | null;
}

// eslint-disable-next-line max-lines-per-function, max-statements -- Form orchestration component with multiple hooks and handlers
export const CreateEnableBankingAccount = ({ connectAccountId, preselectedBankName, preselectedCountry }: Props) => {
    const { t } = useLingui();
    const runWhenFocused = useRunWhenFocused();
    const [step, setStep] = useState(() =>
        isDefined(appAtomRegistry.get(enableBankingCallbackUrlAtom))
            ? EnableBankingSetupStepEnum.WAITING
            : EnableBankingSetupStepEnum.LOADING
    );
    const [banks, setBanks] = useState<readonly EnableBankingBankInterface[]>([]);
    const [bankNameFilter, setBankNameFilter] = useState(preselectedBankName);
    const [authorization, setAuthorization] = useState<EnableBankingAuthorizationInterface | null>(null);
    const [historyDepth, setHistoryDepth] = useState(SyncHistoryDepthEnum.FULL);
    const isPreselected = (bank: EnableBankingBankInterface) =>
        bank.name.toLocaleLowerCase() === preselectedBankName?.toLocaleLowerCase() && bank.country === (preselectedCountry ?? bank.country);
    const candidateBanks = isDefined(bankNameFilter) ? banks.filter(isPreselected) : banks;
    const { isLoading: isBusy, run } = useSingleFlight();
    const keyState = useEnableBankingKeyState();
    const { loadBanks, beginAuthorization, restartAuthorization } = useEnableBankingBankLoading(connectAccountId);

    const {
        accountSelection,
        isLoading: isSettingUp,
        handleGoBack,
        handleSetupSync,
        isStartSyncDisabled
    } = useSyncAccountSetupFlow(EnableBankingSyncService, (enableBankingSyncService, selectedAccountIds) =>
        isDefined(authorization)
            ? enableBankingSyncService.setupAccountSyncBatch(authorization.token, authorization.accounts, selectedAccountIds, historyDepth)
            : Effect.void
    );

    const showKeyStep = (error: unknown) =>
        Effect.sync(() => {
            keyState.reportKeyError(error);
            setStep(EnableBankingSetupStepEnum.KEY);
        });

    const listBanksWithKey = (keyApplicationId: string, pem: string | null) =>
        keyState.saveKey(keyApplicationId, pem).pipe(
            Effect.andThen(loadBanks(keyApplicationId)),
            Effect.tap(listedBanks => Effect.sync(() => void setBanks(listedBanks))),
            Effect.tapError(showKeyStep)
        );

    const startAuthorization = (authorizationApplicationId: string, bank: EnableBankingBankInterface) =>
        Effect.suspend(() => {
            setBankNameFilter(null);
            setStep(EnableBankingSetupStepEnum.WAITING);

            return beginAuthorization(authorizationApplicationId, bank);
        }).pipe(Effect.tapError(() => Effect.sync(() => void setStep(EnableBankingSetupStepEnum.BANK))));

    const connectWithKey = (keyApplicationId: string, pem: string | null) =>
        listBanksWithKey(keyApplicationId, pem).pipe(
            Effect.flatMap(listedBanks => {
                const preselectedBanks = listedBanks.filter(bank => isDefined(bankNameFilter) && isPreselected(bank) && bank.isSupported);
                const preselectedBank = preselectedBanks.find(bank => bank.country === getDeviceRegionCode()) ?? preselectedBanks.at(0);

                return isDefined(preselectedBank)
                    ? startAuthorization(keyApplicationId, preselectedBank)
                    : Effect.sync(() => void setStep(EnableBankingSetupStepEnum.BANK));
            })
        );

    const withSavedKey = <E, R>(onFound: (savedApplicationId: string) => Effect.Effect<void, E, R>) =>
        Effect.flatMap(keyState.findSavedKey.pipe(Effect.orElseSucceed(() => null)), savedApplicationId =>
            isDefined(savedApplicationId) ? onFound(savedApplicationId) : Effect.sync(() => void setStep(EnableBankingSetupStepEnum.GUIDE))
        );

    const showBanks = Effect.suspend(() => {
        setBankNameFilter(null);
        setStep(EnableBankingSetupStepEnum.BANK);

        return isEmptyArray(banks) ? withSavedKey(savedApplicationId => listBanksWithKey(savedApplicationId, null)) : Effect.void;
    });

    const resumeWithSavedKey = useEffectEvent(() => {
        if (step !== EnableBankingSetupStepEnum.WAITING) {
            const nextStep = isDefined(preselectedBankName) ? EnableBankingSetupStepEnum.WAITING : EnableBankingSetupStepEnum.BANK;

            void run(
                withSavedKey(savedApplicationId =>
                    Effect.sync(() => void setStep(nextStep)).pipe(Effect.andThen(connectWithKey(savedApplicationId, null)))
                )
            );
        }
    });

    useEffect(() => {
        resumeWithSavedKey();
    }, []);

    useEnableBankingCallback(
        { run, isLoading: isBusy },
        result => {
            const selectablePreviews = result.previews.filter(preview => !preview.isParked);

            if (
                !isDefined(result.connectChoices) &&
                isDefined(result.integrationId) &&
                selectablePreviews.every(preview => preview.hasSync)
            ) {
                Toast.show({ type: 'success', text1: t`Bank authorized again`, text2: t`Syncing resumes automatically.` });
                runWhenFocused(
                    () => void router.dismissTo({ pathname: '/bank-integration/[id]', params: { id: String(result.integrationId) } })
                );
            } else {
                accountSelection.setPreviews(selectablePreviews, selectablePreviews);
                setAuthorization(result);
                setStep(EnableBankingSetupStepEnum.ACCOUNTS);
            }
        },
        () => Effect.ignore(showBanks)
    );

    const handlePickKey = () =>
        void run(
            keyState.pickKey.pipe(
                Effect.tapError(showKeyStep),
                Effect.flatMap(picked => {
                    if (!isDefined(picked)) {
                        return Effect.void;
                    }

                    return isDefined(picked.applicationId)
                        ? connectWithKey(picked.applicationId, picked.pem)
                        : showKeyStep(EnableBankingSetupError.make({ reason: EnableBankingSetupErrorReasonEnum.APPLICATION_ID_MISSING }));
                })
            )
        );

    const runWithParsedKey = <E,>(action: (keyApplicationId: string) => Effect.Effect<void, E, AppServices>) => {
        if (isDefined(keyState.parsedApplicationId)) {
            void run(action(keyState.parsedApplicationId));
        }
    };

    const handleContinue = () => void runWithParsedKey(keyApplicationId => connectWithKey(keyApplicationId, keyState.pickedPem));
    const handleSelectBank = (bank: EnableBankingBankInterface) =>
        void runWithParsedKey(keyApplicationId => startAuthorization(keyApplicationId, bank));
    const handleChangeKey = () => void setStep(EnableBankingSetupStepEnum.KEY);
    const handleRetryAuthorization = () => void run(restartAuthorization.pipe(Effect.catch(() => showBanks)));

    const handleChooseAnotherBank = () =>
        void run(Effect.flatMap(EnableBankingConnectionService, connection => connection.discardPending).pipe(Effect.andThen(showBanks)));

    const handleStepAwareGoBack = () => {
        if (step === EnableBankingSetupStepEnum.WAITING) {
            handleChooseAnotherBank();
        } else if (step === EnableBankingSetupStepEnum.KEY && !isBusy) {
            setStep(EnableBankingSetupStepEnum.GUIDE);
        } else if (step !== EnableBankingSetupStepEnum.KEY && !isBusy) {
            handleGoBack();
        }
    };

    let title = isDefined(preselectedBankName) ? t`Connect ${preselectedBankName}` : t`Connect EU banks`;
    let stepContent: ReactNode = null;
    let footerButton: ReactNode = null;

    switch (step) {
        case EnableBankingSetupStepEnum.GUIDE:
            stepContent = <EnableBankingSetupGuide />;
            footerButton = (
                <PillButton
                    label={t`I have my key file`}
                    onPress={handlePickKey}
                    isLoading={isBusy}
                    testID={CreateEnableBankingAccountSelector.ContinueButton}
                />
            );
            break;
        case EnableBankingSetupStepEnum.KEY:
            title = t`Add your key`;
            stepContent = (
                <EnableBankingKeyStep
                    applicationId={keyState.applicationId}
                    isKeyPicked={keyState.isKeyPicked}
                    error={keyState.keyError}
                    onApplicationIdChange={keyState.handleApplicationIdChange}
                    onPickKey={handlePickKey}
                />
            );
            footerButton = (
                <PillButton
                    label={t`Continue`}
                    onPress={handleContinue}
                    isDisabled={keyState.isContinueDisabled}
                    isLoading={isBusy}
                    testID={CreateEnableBankingAccountSelector.ContinueButton}
                />
            );
            break;
        case EnableBankingSetupStepEnum.WAITING:
            title = t`Authorize at your bank`;
            stepContent = (
                <EnableBankingWaitingStep
                    isBusy={isBusy}
                    onChooseAnotherBank={handleChooseAnotherBank}
                    onRetry={handleRetryAuthorization}
                />
            );
            break;
        case EnableBankingSetupStepEnum.ACCOUNTS:
            title = t`Choose accounts`;
            stepContent = (
                <>
                    <EnableBankingAccountsStep accountSelection={accountSelection} authorization={authorization} />
                    {isEmptyArray(accountSelection.accountPreviews) ? null : (
                        <SyncHistoryStep title={t`History depth`} selectedDepth={historyDepth} onSelect={setHistoryDepth} />
                    )}
                </>
            );
            footerButton = isEmptyArray(accountSelection.accountPreviews) ? null : (
                <PillButton
                    label={t`Start sync`}
                    onPress={handleSetupSync}
                    isDisabled={isStartSyncDisabled}
                    isLoading={isSettingUp}
                    testID={CreateEnableBankingAccountSelector.StartSyncButton}
                />
            );
            break;
        case EnableBankingSetupStepEnum.BANK:
        case EnableBankingSetupStepEnum.LOADING:
        default:
            break;
    }

    if (step === EnableBankingSetupStepEnum.ACCOUNTS && isDefined(authorization?.connectChoices)) {
        return <EnableBankingConnectAccountStep authorization={authorization} choices={authorization.connectChoices} />;
    }

    if (step === EnableBankingSetupStepEnum.BANK) {
        return (
            <EnableBankingBankStep
                banks={candidateBanks}
                isLoading={isBusy}
                preselectedBankName={bankNameFilter}
                onSelectBank={handleSelectBank}
                onGoBack={handleStepAwareGoBack}
            >
                <EnableBankingChangeKeyRow onPress={handleChangeKey} />
            </EnableBankingBankStep>
        );
    }

    return (
        <SyncSetupPage key={step} title={title} onGoBack={handleStepAwareGoBack} footerButton={footerButton}>
            {stepContent}
        </SyncSetupPage>
    );
};
