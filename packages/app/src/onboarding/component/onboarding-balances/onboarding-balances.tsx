import { ExternalSourceEnum, UserIconNameEnum, logAndContinue } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, View } from 'react-native';
import { useKeyboardState } from 'react-native-keyboard-controller';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { isDefined, isNotEmptyArray, isPositiveNumber } from '@rnw-community/shared';

import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { PillButton } from '../../../@generic/component/pill-button/pill-button';
import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { MANUAL_BALANCE_ACCOUNT_TYPES } from '../../../account/constant/manual-balance-account-types.constant';
import { useSearchAccountsSortedQuery } from '../../../account/query/use-search-accounts-sorted.query';
import { ONBOARDING_ACCOUNT_OPTIONS } from '../../constant/onboarding-account-options.constant';
import { OnboardingStepEnum } from '../../enum/onboarding-step.enum';
import { useOnboardingFileState } from '../../hook/use-onboarding-file-state.hook';
import { useOnboardingNavigation } from '../../hook/use-onboarding-navigation.hook';
import { OnboardingService } from '../../service/onboarding.service';
import { OnboardingBalanceRow } from '../onboarding-balance-row/onboarding-balance-row';
import { OnboardingBankBalanceRow } from '../onboarding-bank-balance-row/onboarding-bank-balance-row';
import { OnboardingImportRow } from '../onboarding-import-row/onboarding-import-row';
import { OnboardingKeyboardCommitButton } from '../onboarding-keyboard-commit-button/onboarding-keyboard-commit-button';
import { OnboardingStepIntro } from '../onboarding-step-intro/onboarding-step-intro';
import { OnboardingStepLayout } from '../onboarding-step-layout/onboarding-step-layout';
import { OnboardingStepScroll } from '../onboarding-step-scroll/onboarding-step-scroll';

import { OnboardingBalancesSelector } from './onboarding-balances.selector';

import type { TextInput } from 'react-native';

// eslint-disable-next-line max-lines-per-function, max-statements -- Form orchestration component with multiple hooks and handlers
export const OnboardingBalances = () => {
    const { t } = useLingui();

    const [balances, setBalances] = useState<Readonly<Record<number, number>>>({});
    const [isSaving, setIsSaving] = useState(false);
    const [focusedAccountId, setFocusedAccountId] = useState<number | null>(null);
    const inputsRef = useRef(new Map<number, TextInput>());

    const { goToStep } = useOnboardingNavigation();
    const { accounts, isLoading } = useSearchAccountsSortedQuery();
    const { state, detail, lock } = useOnboardingFileState();
    const isKeyboardVisible = useKeyboardState(keyboardState => keyboardState.isVisible);

    const bankCaptionBySource: Partial<Record<ExternalSourceEnum, string>> = {
        [ExternalSourceEnum.MONOBANK]: t`Synced from Monobank`,
        [ExternalSourceEnum.ENABLE_BANKING]: t`Synced from your bank`,
        [ExternalSourceEnum.PRIVATBANK]: t`From your bank statement`,
        [ExternalSourceEnum.ERSTE]: t`From your bank statement`
    };
    const bankAccounts = accounts.flatMap(account => {
        const caption = isDefined(account.externalSource) ? bankCaptionBySource[account.externalSource] : null;

        return isDefined(caption) ? [{ account, caption }] : [];
    });
    const bankAccountIds = new Set(bankAccounts.map(bankAccount => bankAccount.account.id));
    const accountTypeOrder = ONBOARDING_ACCOUNT_OPTIONS.map(option => option.type);
    const manualAccounts = accounts
        .filter(account => MANUAL_BALANCE_ACCOUNT_TYPES.has(account.type) && !bankAccountIds.has(account.id))
        .sort((left, right) => accountTypeOrder.indexOf(left.type) - accountTypeOrder.indexOf(right.type));
    const enteredBalances = manualAccounts
        .filter(account => (balances[account.id] ?? 0) !== 0)
        .map(account => ({ accountId: account.id, balance: balances[account.id] ?? 0 }));

    const handleBalanceChange = (accountId: number, value: number) => {
        setBalances(currentBalances => ({ ...currentBalances, [accountId]: value }));
    };

    const handleRegisterInput = (accountId: number, input: TextInput | null) => {
        if (isDefined(input)) {
            inputsRef.current.set(accountId, input);
        } else {
            inputsRef.current.delete(accountId);
        }
    };

    const handleLaterPress = () => void goToStep(OnboardingStepEnum.AI);

    const handleSavePress = () => {
        setIsSaving(true);
        appRuntime.runFork(
            logAndContinue(
                Effect.flatMap(OnboardingService, onboardingService => onboardingService.saveBalances(enteredBalances)).pipe(
                    Effect.andThen(Effect.sync(() => void goToStep(OnboardingStepEnum.AI))),
                    Effect.ensuring(Effect.sync(() => void setIsSaving(false)))
                )
            )
        );
    };

    const handleMonobankPress = () =>
        void router.push({ pathname: '/create-account/[type]', params: { type: ExternalSourceEnum.MONOBANK } });

    const handleEuBanksPress = () =>
        void router.push({ pathname: '/create-account/[type]', params: { type: ExternalSourceEnum.ENABLE_BANKING } });

    const handleStatementPress = () => {
        Alert.alert(t`Which bank is the statement from?`, t`Budgie reads these statements on this phone.`, [
            {
                text: t`Privatbank (XLSX)`,
                onPress: () => void router.push({ pathname: '/create-account/[type]', params: { type: ExternalSourceEnum.PRIVATBANK } })
            },
            {
                text: t`Erste Bank (PDF)`,
                onPress: () => void router.push({ pathname: '/create-account/[type]', params: { type: ExternalSourceEnum.ERSTE } })
            },
            { text: t`Cancel`, style: 'cancel' }
        ]);
    };

    const hasAccounts = isNotEmptyArray(accounts);
    const hasManualAccounts = isNotEmptyArray(manualAccounts);

    const hasBankAccounts = isNotEmptyArray(bankAccounts);
    const hasEnteredBalances = isNotEmptyArray(enteredBalances);
    const hasListedAccounts = hasManualAccounts || hasBankAccounts;

    const countBankAccountsFrom = (sources: readonly ExternalSourceEnum[]) =>
        bankAccounts.filter(({ account }) => isDefined(account.externalSource) && sources.includes(account.externalSource)).length;

    const isMonobankConnected = isPositiveNumber(countBankAccountsFrom([ExternalSourceEnum.MONOBANK]));
    const isEuBankConnected = isPositiveNumber(countBankAccountsFrom([ExternalSourceEnum.ENABLE_BANKING]));
    const isStatementImported = isPositiveNumber(countBankAccountsFrom([ExternalSourceEnum.PRIVATBANK, ExternalSourceEnum.ERSTE]));
    const hasImportSources = !isMonobankConnected || !isEuBankConnected || !isStatementImported;

    const continueLabel = hasAccounts ? t`Continue` : t`Continue without accounts`;
    const handleContinuePress = hasEnteredBalances ? handleSavePress : handleLaterPress;
    const focusedIndex = manualAccounts.findIndex(account => account.id === focusedAccountId);
    const nextAccount = focusedIndex === -1 ? null : manualAccounts.at(focusedIndex + 1);
    const handleNextPress = () => {
        if (isDefined(nextAccount)) {
            inputsRef.current.get(nextAccount.id)?.focus();
        }
    };
    const keyboardLabel = isDefined(nextAccount) ? t`Next` : continueLabel;
    const handleKeyboardPress = isDefined(nextAccount) ? handleNextPress : handleContinuePress;
    const title = hasAccounts ? t`What’s in them today?` : t`No accounts yet`;
    const description = hasAccounts ? t`A rough number is fine. Fix it any time.` : t`Import accounts now, or add them later in Budgie.`;
    const importTitle = hasListedAccounts ? t`Or import from` : t`Import`;

    const footer = isKeyboardVisible ? (
        <View className="flex-row justify-end">
            <OnboardingKeyboardCommitButton
                testID={OnboardingBalancesSelector.KeyboardSaveButton}
                label={keyboardLabel}
                isLoading={isSaving}
                onPress={handleKeyboardPress}
            />
        </View>
    ) : (
        <Animated.View entering={FadeIn} exiting={FadeOut}>
            <PillButton
                testID={OnboardingBalancesSelector.SaveButton}
                label={continueLabel}
                isLoading={isSaving}
                onPress={handleContinuePress}
            />
        </Animated.View>
    );

    return (
        <OnboardingStepLayout
            step={OnboardingStepEnum.BALANCES}
            fileState={state}
            fileDetail={detail}
            fileLock={lock}
            isLoading={isLoading}
            footer={footer}
        >
            <OnboardingStepScroll>
                <OnboardingStepIntro title={title} description={description} />

                {hasListedAccounts ? (
                    <GroupedListSection title={t`Accounts`}>
                        {manualAccounts.map(account => (
                            <OnboardingBalanceRow
                                key={account.id}
                                account={account}
                                instrumentSymbol={account.instrument.symbol}
                                value={balances[account.id] ?? 0}
                                onChangeValue={handleBalanceChange}
                                onFocusAccount={setFocusedAccountId}
                                registerInput={handleRegisterInput}
                            />
                        ))}
                        {bankAccounts.map(({ account, caption }) => (
                            <OnboardingBankBalanceRow
                                key={account.id}
                                testID={OnboardingBalancesSelector.BankAccount(account.id)}
                                account={account}
                                instrumentSymbol={account.instrument.symbol}
                                caption={caption}
                            />
                        ))}
                    </GroupedListSection>
                ) : null}

                {hasImportSources ? (
                    <GroupedListSection title={importTitle}>
                        {isMonobankConnected ? null : (
                            <OnboardingImportRow
                                testID={OnboardingBalancesSelector.MonobankOption}
                                icon={UserIconNameEnum.Link}
                                title={t`Monobank`}
                                subtitle={t`Token stays on this phone, sent only to Monobank.`}
                                onPress={handleMonobankPress}
                            />
                        )}
                        {isEuBankConnected ? null : (
                            <OnboardingImportRow
                                testID={OnboardingBalancesSelector.EuBanksOption}
                                icon={UserIconNameEnum.Landmark}
                                title={t`EU banks`}
                                subtitle={t`Trade Republic, N26 and other EU banks, read-only.`}
                                onPress={handleEuBanksPress}
                            />
                        )}
                        {isStatementImported ? null : (
                            <OnboardingImportRow
                                testID={OnboardingBalancesSelector.StatementOption}
                                icon={UserIconNameEnum.FileText}
                                title={t`Bank statement`}
                                subtitle={t`Erste (PDF) or Privatbank (XLSX), read on this phone.`}
                                onPress={handleStatementPress}
                            />
                        )}
                    </GroupedListSection>
                ) : null}
            </OnboardingStepScroll>
        </OnboardingStepLayout>
    );
};
