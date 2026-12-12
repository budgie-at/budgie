import { AccountTypeEnum, logAndContinue } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { useFocusEffect, useNavigation } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { isNotEmptyArray } from '@rnw-community/shared';

import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { PillButton } from '../../../@generic/component/pill-button/pill-button';
import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { toastOnFailure } from '../../../@generic/utils/toast-on-failure.util';
import { useSearchAccountsSortedQuery } from '../../../account/query/use-search-accounts-sorted.query';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { ONBOARDING_ACCOUNT_OPTIONS } from '../../constant/onboarding-account-options.constant';
import { useOnboardingDraftContext } from '../../context/onboarding-draft.context';
import { OnboardingStepEnum } from '../../enum/onboarding-step.enum';
import { useOnboardingNavigation } from '../../hook/use-onboarding-navigation.hook';
import { OnboardingService } from '../../service/onboarding.service';
import { OnboardingAccountRow } from '../onboarding-account-row/onboarding-account-row';
import { OnboardingCurrencyRow } from '../onboarding-currency-row/onboarding-currency-row';
import { OnboardingFooterAction } from '../onboarding-footer-action/onboarding-footer-action';
import { OnboardingStepIntro } from '../onboarding-step-intro/onboarding-step-intro';
import { OnboardingStepLayout } from '../onboarding-step-layout/onboarding-step-layout';
import { OnboardingStepScroll } from '../onboarding-step-scroll/onboarding-step-scroll';

import { OnboardingAccountsSelector } from './onboarding-accounts.selector';

import type { OnboardingAccountOptionInterface } from '../../interface/onboarding-account-option.interface';
import type * as Fiber from 'effect/Fiber';

// eslint-disable-next-line max-lines-per-function, max-statements -- Form orchestration component with multiple hooks and handlers
export const OnboardingAccounts = () => {
    const { t } = useLingui();

    const { accountDraft, setAccountDraft } = useOnboardingDraftContext();
    const [selectedTypes, setSelectedTypes] = useState<ReadonlySet<AccountTypeEnum>>(
        () => new Set(accountDraft?.map(account => account.type))
    );
    const [isSaving, setIsSaving] = useState(false);
    const saveFiber = useRef<Fiber.Fiber<void> | null>(null);
    const navigation = useNavigation();

    useFocusEffect(useCallback(() => () => saveFiber.current?.interruptUnsafe(), []));

    const { goToStep, completeOnboarding } = useOnboardingNavigation();
    const { accounts, isLoading } = useSearchAccountsSortedQuery();
    const isPinEnabled = useSetting('isPinEnabled');

    const accountOptions: readonly OnboardingAccountOptionInterface[] = ONBOARDING_ACCOUNT_OPTIONS.map(option => ({
        ...option,
        title: t(option.title)
    }));

    const existingTypes = new Set(accounts.map(account => account.type));
    const isTypeSelected = (type: AccountTypeEnum) => selectedTypes.has(type) || existingTypes.has(type);
    const selectedAccounts = accountOptions.filter(option => isTypeSelected(option.type));

    const handleToggleType = (type: AccountTypeEnum) => {
        if (existingTypes.has(type)) {
            return;
        }

        setSelectedTypes(currentTypes => {
            const nextTypes = new Set(currentTypes);

            if (nextTypes.has(type)) {
                nextTypes.delete(type);
            } else {
                nextTypes.add(type);
            }

            return nextTypes;
        });
    };

    const handleContinue = (selection: readonly OnboardingAccountOptionInterface[]) => {
        if (isSaving) {
            return;
        }
        if (isPinEnabled && !isNotEmptyArray(selection)) {
            completeOnboarding();

            return;
        }

        setIsSaving(true);
        saveFiber.current = appRuntime.runFork(
            logAndContinue(
                Effect.gen(function* () {
                    const service = yield* OnboardingService;
                    if (isPinEnabled) {
                        yield* service.provisionAccounts(selection);
                    } else {
                        yield* service.saveAccountDraft(selection.map(account => account.type));
                    }
                }).pipe(
                    toastOnFailure(t`Something went wrong`),
                    Effect.andThen(
                        Effect.sync(() => {
                            if (!navigation.isFocused()) {
                                return;
                            }

                            setAccountDraft(selection);
                            goToStep(isPinEnabled ? OnboardingStepEnum.BALANCES : OnboardingStepEnum.PROTECTION);
                        })
                    ),
                    Effect.ensuring(Effect.sync(() => void setIsSaving(false)))
                )
            )
        );
    };

    const handleAddPress = () => void handleContinue(selectedAccounts);
    const handleSkipPress = () => void handleContinue([]);
    const isAddDisabled = !isNotEmptyArray(selectedAccounts);

    return (
        <OnboardingStepLayout
            step={OnboardingStepEnum.ACCOUNTS}
            isLoading={isLoading}
            footer={
                <>
                    <PillButton
                        testID={OnboardingAccountsSelector.AddButton}
                        label={t`Continue`}
                        isDisabled={isAddDisabled}
                        isLoading={isSaving}
                        onPress={handleAddPress}
                    />
                    <OnboardingFooterAction
                        testID={OnboardingAccountsSelector.LeaveEmptyButton}
                        label={t`Add accounts later`}
                        isDisabled={isSaving}
                        onPress={handleSkipPress}
                    />
                </>
            }
        >
            <OnboardingStepScroll>
                <OnboardingStepIntro
                    title={t`What do you want to track?`}
                    description={t`Choose accounts to update by hand. This won’t connect to your bank.`}
                />

                <OnboardingCurrencyRow />

                <GroupedListSection>
                    {accountOptions.map(option => (
                        <OnboardingAccountRow
                            key={option.type}
                            testID={OnboardingAccountsSelector.Option(option.type)}
                            option={option}
                            isSelected={isTypeSelected(option.type)}
                            isLocked={existingTypes.has(option.type)}
                            onToggle={handleToggleType}
                        />
                    ))}
                </GroupedListSection>
            </OnboardingStepScroll>
        </OnboardingStepLayout>
    );
};
