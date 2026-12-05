import { ExternalSourceEnum, UserIconNameEnum, logAndContinue } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';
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
import { OnboardingFooterAction } from '../onboarding-footer-action/onboarding-footer-action';
import { OnboardingImportRow } from '../onboarding-import-row/onboarding-import-row';
import { OnboardingKeyboardControls } from '../onboarding-keyboard-controls/onboarding-keyboard-controls';
import { OnboardingStepIntro } from '../onboarding-step-intro/onboarding-step-intro';
import { OnboardingStepLayout } from '../onboarding-step-layout/onboarding-step-layout';
import { OnboardingStepScroll } from '../onboarding-step-scroll/onboarding-step-scroll';

import { OnboardingBalancesSelector } from './onboarding-balances.selector';

// eslint-disable-next-line max-lines-per-function, max-statements -- Form orchestration component with multiple hooks and handlers
export const OnboardingBalances = () => {
    const { t } = useLingui();

    const [balances, setBalances] = useState<Readonly<Record<number, number>>>({});
    const [isSaving, setIsSaving] = useState(false);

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
    const monobankTitle = isMonobankConnected ? t`Monobank connected` : t`Monobank`;
    const monobankDescription = isMonobankConnected
        ? t`Balances come straight from the bank.`
        : t`Token stays on this phone, sent only to Monobank.`;

    const isEuBankConnected = isPositiveNumber(countBankAccountsFrom([ExternalSourceEnum.ENABLE_BANKING]));
    const euBankTitle = isEuBankConnected ? t`EU bank connected` : t`EU banks`;
    const euBankDescription = isEuBankConnected
        ? t`Balances come straight from the bank.`
        : t`Trade Republic, N26 and other EU banks, read-only.`;

    const isStatementImported = isPositiveNumber(countBankAccountsFrom([ExternalSourceEnum.PRIVATBANK, ExternalSourceEnum.ERSTE]));
    const statementTitle = isStatementImported ? t`Statement imported` : t`Bank statement`;
    const statementDescription = isStatementImported
        ? t`Balances come from the statement.`
        : t`Erste (PDF) or Privatbank (XLSX), read on this phone.`;

    const isContinueWithBankBalances = hasBankAccounts && !hasEnteredBalances;
    const isSaveDisabled = hasAccounts && !hasEnteredBalances && !hasBankAccounts;
    const isLaterVisible = hasManualAccounts && !isContinueWithBankBalances;
    const isPrimaryVisible = !isKeyboardVisible;
    const balancesLabel = isSaveDisabled ? t`Enter a balance to save` : t`Save balances`;
    const accountsLabel = isContinueWithBankBalances ? t`Continue` : balancesLabel;
    const saveLabel = hasAccounts ? accountsLabel : t`Continue without accounts`;
    const handleContinuePress = hasEnteredBalances ? handleSavePress : handleLaterPress;
    const title = hasAccounts ? t`What’s in them today?` : t`No accounts yet`;
    const description = hasAccounts ? t`A rough number is fine. Fix it any time.` : t`Import accounts now, or add them later in Budgie.`;
    const importTitle = hasListedAccounts ? t`Or import from` : t`Import`;

    return (
        <OnboardingStepLayout
            step={OnboardingStepEnum.BALANCES}
            fileState={state}
            fileDetail={detail}
            fileLock={lock}
            isLoading={isLoading}
            footer={
                <>
                    <OnboardingKeyboardControls />
                    {isPrimaryVisible ? (
                        <Animated.View entering={FadeIn} exiting={FadeOut}>
                            <PillButton
                                testID={OnboardingBalancesSelector.SaveButton}
                                label={saveLabel}
                                isDisabled={isSaveDisabled}
                                isLoading={isSaving}
                                onPress={handleContinuePress}
                            />
                        </Animated.View>
                    ) : null}
                    {isLaterVisible ? (
                        <OnboardingFooterAction
                            testID={OnboardingBalancesSelector.LaterButton}
                            label={t`Add balances later`}
                            onPress={handleLaterPress}
                        />
                    ) : null}
                </>
            }
        >
            <OnboardingStepScroll>
                <OnboardingStepIntro title={title} description={description} />

                {hasListedAccounts ? (
                    <GroupedListSection title={t`Accounts`}>
                        {manualAccounts.map(account => (
                            <OnboardingBalanceRow
                                key={account.id}
                                account={account}
                                value={balances[account.id] ?? 0}
                                onChangeValue={handleBalanceChange}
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

                <GroupedListSection title={importTitle}>
                    <OnboardingImportRow
                        testID={OnboardingBalancesSelector.MonobankOption}
                        icon={UserIconNameEnum.Link}
                        isImported={isMonobankConnected}
                        title={monobankTitle}
                        subtitle={monobankDescription}
                        onPress={handleMonobankPress}
                    />
                    <OnboardingImportRow
                        testID={OnboardingBalancesSelector.EuBanksOption}
                        icon={UserIconNameEnum.Landmark}
                        isImported={isEuBankConnected}
                        title={euBankTitle}
                        subtitle={euBankDescription}
                        onPress={handleEuBanksPress}
                    />
                    <OnboardingImportRow
                        testID={OnboardingBalancesSelector.StatementOption}
                        icon={UserIconNameEnum.FileText}
                        isImported={isStatementImported}
                        title={statementTitle}
                        subtitle={statementDescription}
                        onPress={handleStatementPress}
                    />
                </GroupedListSection>
            </OnboardingStepScroll>
        </OnboardingStepLayout>
    );
};
