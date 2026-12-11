import { useAtomValue } from '@effect/atom-react/Hooks';
import { Suspense } from 'react';

import { IS_CLOUD_BACKUP_SUPPORTED } from '../../../cloud-backup/constant/is-cloud-backup-supported.constant';
import { CloudSyncLineagePrompt } from '../../../cloud-sync/component/cloud-sync-lineage-prompt/cloud-sync-lineage-prompt';
import { LazyFinanceChatSessionGuard } from '../../../finance-chat/component/lazy-finance-chat-session-guard/lazy-finance-chat-session-guard';
import { HouseholdJoinNavigator } from '../../../household/component/household-join-navigator/household-join-navigator';
import { ReceiptLaunchHandler } from '../../../receipt/components/receipt-launch-handler/receipt-launch-handler';
import { splashScreenHiddenAtom } from '../../constant/splash-screen-hidden-atom.constant';
import { isAiEnabled } from '../../utils/is-ai-enabled.util';
import { NotificationLaunchHandler } from '../notification-launch-handler/notification-launch-handler';

export const DeferredRootHandlers = () => {
    const isSplashScreenHidden = useAtomValue(splashScreenHiddenAtom);

    if (!isSplashScreenHidden) {
        return null;
    }

    return (
        <>
            <ReceiptLaunchHandler />
            <NotificationLaunchHandler />
            {isAiEnabled() ? (
                <Suspense fallback={null}>
                    <LazyFinanceChatSessionGuard />
                </Suspense>
            ) : null}
            {IS_CLOUD_BACKUP_SUPPORTED ? <CloudSyncLineagePrompt /> : null}
            {IS_CLOUD_BACKUP_SUPPORTED ? <HouseholdJoinNavigator /> : null}
        </>
    );
};
