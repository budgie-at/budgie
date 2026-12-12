import { UserIconNameEnum } from '@budgie/contracts';
import { Trans, useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { Redirect } from 'expo-router';
import { Text } from 'react-native';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { GroupedListIcon } from '../../../@generic/component/grouped-list-icon/grouped-list-icon';
import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/row-primary-max-font-size-multiplier.constant';
import { IS_CLOUD_BACKUP_SUPPORTED } from '../../../cloud-backup/constant/is-cloud-backup-supported.constant';
import { useOnboardingDraftContext } from '../../context/onboarding-draft.context';
import { OnboardingStepEnum } from '../../enum/onboarding-step.enum';
import { useOnboardingNavigation } from '../../hook/use-onboarding-navigation.hook';
import { useOnboardingSave } from '../../hook/use-onboarding-save.hook';
import { OnboardingService } from '../../service/onboarding.service';
import { OnboardingStepIntro } from '../onboarding-step-intro/onboarding-step-intro';
import { OnboardingStepLayout } from '../onboarding-step-layout/onboarding-step-layout';
import { OnboardingStepScroll } from '../onboarding-step-scroll/onboarding-step-scroll';

import { OnboardingKeySelector } from './onboarding-key.selector';

export const OnboardingKey = () => {
    const { t } = useLingui();
    const { goToStep, replaceWithStep, completion } = useOnboardingNavigation();
    const { accountDraft } = useOnboardingDraftContext();
    const { isSaving, canProceed, save } = useOnboardingSave();
    const choiceProps = { disabled: isSaving, accessibilityState: { disabled: isSaving, busy: isSaving } };
    const handlePinPress = () => {
        if (canProceed()) {
            goToStep(OnboardingStepEnum.PIN);
        }
    };
    const handlePhoneLockPress = () => {
        if (!isNotEmptyArray(accountDraft)) {
            save(completion);

            return;
        }

        save(
            Effect.flatMap(OnboardingService, service =>
                service.provisionAccounts(accountDraft).pipe(Effect.andThen(service.clearAccountDraft))
            ),
            () => void replaceWithStep(OnboardingStepEnum.BALANCES)
        );
    };
    const privacyFooter = IS_CLOUD_BACKUP_SUPPORTED
        ? t`Budgie works offline. Backups and sync use your iCloud.`
        : t`Budgie works offline and saves your entries on this phone.`;

    if (!isDefined(accountDraft)) {
        return <Redirect href="/onboarding/accounts" />;
    }

    return (
        <OnboardingStepLayout step={OnboardingStepEnum.PROTECTION}>
            <OnboardingStepScroll>
                <OnboardingStepIntro
                    title={t`How do you want to unlock Budgie?`}
                    description={t`Choose how to protect the entries you save on this phone.`}
                />

                <GroupedListSection footer={privacyFooter}>
                    <GroupedListRow
                        testID={OnboardingKeySelector.PinOption}
                        left={<GroupedListIcon icon={UserIconNameEnum.KeyRound} />}
                        title={
                            <Text maxFontSizeMultiplier={ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER} className="text-primary text-[17px]">
                                <Trans>Create a Budgie PIN</Trans>
                            </Text>
                        }
                        subtitle={
                            <Text
                                maxFontSizeMultiplier={ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER}
                                className="text-secondary-foreground text-[13px] leading-[18px]"
                            >
                                <Trans>Encrypt your entries with a new PIN just for Budgie.</Trans>
                            </Text>
                        }
                        pressableProps={choiceProps}
                        onPress={handlePinPress}
                    />
                    <GroupedListRow
                        testID={OnboardingKeySelector.PhoneLockOption}
                        left={<GroupedListIcon icon={UserIconNameEnum.Smartphone} />}
                        title={
                            <Text maxFontSizeMultiplier={ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER} className="text-primary text-[17px]">
                                <Trans>Use my phone’s lock</Trans>
                            </Text>
                        }
                        subtitle={
                            <Text
                                maxFontSizeMultiplier={ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER}
                                className="text-secondary-foreground text-[13px] leading-[18px]"
                            >
                                <Trans>Anyone who unlocks this phone can open Budgie.</Trans>
                            </Text>
                        }
                        pressableProps={choiceProps}
                        onPress={handlePhoneLockPress}
                    />
                </GroupedListSection>
            </OnboardingStepScroll>
        </OnboardingStepLayout>
    );
};
