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
import { SettingsRowAccessory } from '../../../settings/components/settings-row-accessory/settings-row-accessory';
import { SettingsRowIcon } from '../../../settings/components/settings-row-icon/settings-row-icon';
import { SettingsRow } from '../../../settings/components/settings-row/settings-row';
import { SettingsRowAccessoryKindEnum } from '../../../settings/enum/settings-row-accessory-kind.enum';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { updateSettingsMutation } from '../../../settings/mutation/update-settings.mutation';
import { useCloudSyncStatusLabel } from '../../hook/use-cloud-sync-status-label.hook';
import { CloudSyncDetailsRow } from '../cloud-sync-details-row/cloud-sync-details-row';

import { CloudSyncRowSelector } from './cloud-sync-row.selector';

export const CloudSyncRow = () => {
    const { t } = useLingui();
    const isEnabled = useSetting('cloudSyncEnabled');
    const { isAvailable } = useICloudAccount();
    const { label, isHealthy, isSignedOut, isFailed } = useCloudSyncStatusLabel();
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

    const handleRetry = () => {
        void run(
            Effect.flatMap(CloudSyncService, cloudSyncService => cloudSyncService.retry).pipe(
                toastOnFailure(t`Could not restart iCloud sync`, t`Try again`)
            )
        );
    };

    const offLabel = isAccountUnavailable ? t`Sign in to iCloud to turn on` : t`Turned off`;
    const warning = (
        <View className="flex-row items-start gap-x-xs">
            <Icon icon={UserIconNameEnum.TriangleAlert} size={13} className="mt-xxs text-warning-strong" />
            <Text className={cn('shrink text-warning-strong', GROUPED_LIST_SUBTITLE_CLASSNAME)} maxFontSizeMultiplier={2}>
                {label}
            </Text>
        </View>
    );
    const status = isHealthy ? label : warning;
    const onLabel = isLoading ? t`Syncing…` : status;
    const subtitle = isOn ? onLabel : offLabel;
    const isRetryVisible = isOn && isFailed && !isLoading;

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
                {...(!isAccountUnavailable && !isLoading && { onChange: handleChange })}
            />
            {isRetryVisible ? (
                <>
                    <SettingsRow
                        icon={UserIconNameEnum.RotateCcw}
                        variant="ghost"
                        title={t`Try again`}
                        right={<SettingsRowAccessory kind={SettingsRowAccessoryKindEnum.ACTION} />}
                        onPress={handleRetry}
                        testID={CloudSyncRowSelector.Retry}
                    />
                    <CloudSyncDetailsRow />
                </>
            ) : null}
        </>
    );
};
