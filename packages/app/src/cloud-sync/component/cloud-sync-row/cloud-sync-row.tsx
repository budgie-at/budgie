import { CloudSyncService } from '@budgie/cloud-sync';
import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { Text, View } from 'react-native';

import { GroupedListSwitchRow } from '../../../@generic/component/grouped-list-switch-row/grouped-list-switch-row';
import { Icon } from '../../../@generic/component/icon/icon';
import { GROUPED_LIST_SUBTITLE_CLASSNAME } from '../../../@generic/constant/grouped-list-subtitle-class-name.constant';
import { useIsAccessibilityTextSize } from '../../../@generic/hook/use-is-accessibility-text-size.hook';
import { useSingleFlight } from '../../../@generic/hook/use-single-flight.hook';
import { cn } from '../../../@generic/utils/cn.util';
import { toastOnFailure } from '../../../@generic/utils/toast-on-failure.util';
import { useICloudAccount } from '../../../cloud-backup/hook/use-icloud-account.hook';
import { SettingsActionRow } from '../../../settings/components/settings-action-row/settings-action-row';
import { SettingsRowIcon } from '../../../settings/components/settings-row-icon/settings-row-icon';
import { updateSettingsMutation } from '../../../settings/mutation/update-settings.mutation';
import { useCloudSyncRetry } from '../../hook/use-cloud-sync-retry.hook';
import { CloudSyncDetailsRow } from '../cloud-sync-details-row/cloud-sync-details-row';

import { CloudSyncRowSelector } from './cloud-sync-row.selector';

export const CloudSyncRow = () => {
    const { t } = useLingui();
    const { isAvailable } = useICloudAccount();
    const { label, isHealthy, isSignedOut, isRetryVisible, isRetrying, isRetryPending, isEnabled, retryFeedback, details, handleRetry } =
        useCloudSyncRetry();
    const { run, isLoading } = useSingleFlight();

    const title = useIsAccessibilityTextSize() ? t`iCloud sync` : t`Sync across devices`;
    const isAccountUnavailable = !isAvailable || isSignedOut;
    const isOn = isEnabled && !isAccountUnavailable;

    const handleChange = (next: boolean) => {
        void run(
            updateSettingsMutation({ cloudSyncEnabled: next }).pipe(
                Effect.andThen(Effect.flatMap(CloudSyncService, cloudSyncService => cloudSyncService.reconfigure)),
                toastOnFailure(t`Could not update iCloud sync`)
            )
        );
    };

    const offLabel = isAccountUnavailable ? t`Sign in to iCloud to turn on` : t`Turned off`;
    const status =
        isHealthy && !isRetrying ? (
            label
        ) : (
            <View className="flex-row items-start gap-x-xs">
                {isHealthy ? null : <Icon icon={UserIconNameEnum.TriangleAlert} size={13} className="mt-xxs text-warning-strong" />}
                <Text className={cn('shrink text-primary', GROUPED_LIST_SUBTITLE_CLASSNAME)} maxFontSizeMultiplier={2}>
                    {label}
                </Text>
            </View>
        );
    const subtitle = isOn ? status : offLabel;
    const isBusy = isLoading || isRetryPending;
    const showActions = isOn && isRetryVisible && !isLoading;
    const detailsProps = isRetrying ? { pointerEvents: 'none' as const, accessibilityElementsHidden: true, className: 'opacity-50' } : {};

    return (
        <>
            <GroupedListSwitchRow
                left={<SettingsRowIcon icon={UserIconNameEnum.RefreshCw} variant="ghost" />}
                title={title}
                subtitle={subtitle}
                value={isOn}
                isLoading={isLoading}
                testID={CloudSyncRowSelector.Card}
                switchTestID={CloudSyncRowSelector.Switch}
                {...(!isAccountUnavailable && !isBusy && { onChange: handleChange })}
            />
            {showActions ? (
                <>
                    <SettingsActionRow
                        icon={UserIconNameEnum.RotateCcw}
                        title={t`Try again`}
                        subtitle={retryFeedback}
                        isLoading={isRetrying}
                        onPress={handleRetry}
                        testID={CloudSyncRowSelector.Retry}
                    />
                    <View {...detailsProps}>
                        <CloudSyncDetailsRow diagnostic={details.diagnostic} errorReason={details.errorReason} />
                    </View>
                </>
            ) : null}
        </>
    );
};
