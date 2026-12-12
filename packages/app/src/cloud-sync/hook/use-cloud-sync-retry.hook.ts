import { CloudSyncService, CloudSyncStatusEnum } from '@budgie/cloud-sync';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { useSingleFlight } from '../../@generic/hook/use-single-flight.hook';
import { toastOnFailure } from '../../@generic/utils/toast-on-failure.util';

import { useCloudSyncStatusLabel } from './use-cloud-sync-status-label.hook';

import type { CloudSyncStatusInterface } from '@budgie/cloud-sync';

export const useCloudSyncRetry = () => {
    const { t } = useLingui();
    const { run, isLoading } = useSingleFlight();
    const { syncStatus, label, isFailed, isHealthy, isSignedOut } = useCloudSyncStatusLabel();
    const [retryStatus, setRetryStatus] = useState<CloudSyncStatusInterface | null>(null);
    const isRetrying = isDefined(retryStatus) && (isLoading || syncStatus.status === CloudSyncStatusEnum.SYNCING);

    useEffect(() => {
        if (isDefined(retryStatus) && !isRetrying) {
            setRetryStatus(null);

            if (syncStatus.status !== CloudSyncStatusEnum.IDLE || syncStatus.lastSyncedAt !== retryStatus.lastSyncedAt) {
                AccessibilityInfo.announceForAccessibilityWithOptions(label, { queue: true });
            }
        }
    }, [isRetrying, label, retryStatus, syncStatus]);

    const handleRetry = () => {
        setRetryStatus(syncStatus);
        AccessibilityInfo.announceForAccessibility(t`Syncing…`);
        void run(
            Effect.flatMap(CloudSyncService, cloudSyncService => cloudSyncService.retry).pipe(
                toastOnFailure(t`Could not restart iCloud sync`, t`Try again`)
            )
        );
    };

    return {
        label: isRetrying ? t`Syncing…` : label,
        isHealthy: isRetrying || isHealthy,
        isSignedOut,
        isRetrying,
        isRetryVisible: isRetrying || isFailed,
        details: retryStatus ?? syncStatus,
        handleRetry
    };
};
