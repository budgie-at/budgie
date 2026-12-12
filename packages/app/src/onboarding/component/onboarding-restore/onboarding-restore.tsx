import { UserIconNameEnum } from '@budgie/contracts';
import { Trans, useLingui } from '@lingui/react/macro';
import { Text } from 'react-native';

import { GroupedListIcon } from '../../../@generic/component/grouped-list-icon/grouped-list-icon';
import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { Icon } from '../../../@generic/component/icon/icon';
import { LoadingContent } from '../../../@generic/component/loading-content/loading-content';
import { ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/row-primary-max-font-size-multiplier.constant';
import { CloudSyncInitialFetchRow } from '../../../cloud-sync/component/cloud-sync-initial-fetch-row/cloud-sync-initial-fetch-row';
import { useCloudSyncInitialFetch } from '../../../cloud-sync/hook/use-cloud-sync-initial-fetch.hook';
import { useRestoreBackup } from '../../../import/hook/use-restore-backup.hook';
import { OnboardingStepEnum } from '../../enum/onboarding-step.enum';
import { OnboardingICloudRestoreRow } from '../onboarding-icloud-restore-row/onboarding-icloud-restore-row';
import { OnboardingKeySelector } from '../onboarding-key/onboarding-key.selector';
import { OnboardingStepIntro } from '../onboarding-step-intro/onboarding-step-intro';
import { OnboardingStepLayout } from '../onboarding-step-layout/onboarding-step-layout';
import { OnboardingStepScroll } from '../onboarding-step-scroll/onboarding-step-scroll';

export const OnboardingRestore = () => {
    const { t } = useLingui();
    const { selectAndRestore, isLoading } = useRestoreBackup();
    const { isFetching } = useCloudSyncInitialFetch();
    const restoreAccessory = (
        <LoadingContent isLoading={isLoading}>
            <Icon icon={UserIconNameEnum.ChevronRight} size={16} className="text-secondary-foreground" />
        </LoadingContent>
    );

    const restorePressableProps = { disabled: isLoading, accessibilityState: { disabled: isLoading, busy: isLoading } };

    return (
        <OnboardingStepLayout step={OnboardingStepEnum.KEY}>
            <OnboardingStepScroll>
                <OnboardingStepIntro title={t`Restore a backup`} />
                <GroupedListSection>
                    {isFetching ? <CloudSyncInitialFetchRow /> : null}
                    <OnboardingICloudRestoreRow />
                    <GroupedListRow
                        testID={OnboardingKeySelector.RestoreButton}
                        left={<GroupedListIcon icon={UserIconNameEnum.ArchiveRestore} />}
                        title={
                            <Text maxFontSizeMultiplier={ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER} className="text-primary text-[17px]">
                                <Trans>Restore from a backup file</Trans>
                            </Text>
                        }
                        right={restoreAccessory}
                        pressableProps={restorePressableProps}
                        onPress={selectAndRestore}
                    />
                </GroupedListSection>
            </OnboardingStepScroll>
        </OnboardingStepLayout>
    );
};
