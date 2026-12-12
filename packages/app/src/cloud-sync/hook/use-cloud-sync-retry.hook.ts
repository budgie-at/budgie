import { CloudSyncService, CloudSyncStatusEnum } from '@budgie/cloud-sync';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { useSingleFlight } from '../../@generic/hook/use-single-flight.hook';
import { toastOnFailure } from '../../@generic/utils/toast-on-failure.util';
import { useSetting } from '../../settings/hook/use-setting.hook';

import { useCloudSyncStatusLabel } from './use-cloud-sync-status-label.hook';

import type { CloudSyncStatusInterface } from '@budgie/cloud-sync';

export const useCloudSyncRetry = () => {
    const { t } = useLingui();
    const isEnabled = useSetting('cloudSyncEnabled');
    const { run, isLoading } = useSingleFlight();
    const { syncStatus, label, isFailed, isHealthy, isSignedOut } = useCloudSyncStatusLabel();
    const [retryStatus, setRetryStatus] = useState<CloudSyncStatusInterface | null>(null);
    const [hasRetryFailed, setHasRetryFailed] = useState(false);
    const pendingAnnouncement = useRef<CloudSyncStatusInterface | null>(null);
    const isRetrying = isEnabled && isDefined(retryStatus) && (isLoading || syncStatus.status === CloudSyncStatusEnum.SYNCING);

    if (isDefined(retryStatus) && !isRetrying) {
        setRetryStatus(null);
        setHasRetryFailed(isEnabled && isFailed && syncStatus !== retryStatus);
    } else if (hasRetryFailed && (!isEnabled || !isFailed)) {
        setHasRetryFailed(false);
    }

    const retryFeedback = hasRetryFailed ? t`Sync failed again` : null;

    useEffect(() => {
        const previous = pendingAnnouncement.current;

        if (isDefined(previous) && !isRetrying) {
            pendingAnnouncement.current = null;

            if (
                isEnabled &&
                syncStatus !== previous &&
                (syncStatus.status !== CloudSyncStatusEnum.IDLE ||
                    syncStatus.isQuotaExceeded ||
                    syncStatus.lastSyncedAt !== previous.lastSyncedAt)
            ) {
                const announcement = isDefined(retryFeedback) ? `${retryFeedback}. ${label}` : label;

                AccessibilityInfo.announceForAccessibilityWithOptions(announcement, { queue: true });
            }
        }
    }, [isEnabled, isRetrying, label, retryFeedback, syncStatus]);

    return {
        label: isRetrying ? t`Syncing…` : label,
        isHealthy: isRetrying || isHealthy,
        isSignedOut,
        isRetrying,
        isEnabled,
        retryFeedback,
        isRetryVisible: isRetrying || isFailed,
        details: isRetrying && isDefined(retryStatus) ? retryStatus : syncStatus,
        handleRetry: () => {
            pendingAnnouncement.current = syncStatus;
            setRetryStatus(syncStatus);
            setHasRetryFailed(false);
            AccessibilityInfo.announceForAccessibility(t`Syncing…`);
            void run(
                Effect.flatMap(CloudSyncService, cloudSyncService => cloudSyncService.retry).pipe(
                    toastOnFailure(t`Could not restart iCloud sync`, t`Try again`)
                )
            );
        }
    };
};
