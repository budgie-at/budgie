import { CloudSyncService } from '@budgie/cloud-sync';
import { UserIconNameEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { Text } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { GROUPED_LIST_SUBTITLE_CLASSNAME } from '../../../@generic/constant/grouped-list-subtitle-class-name.constant';
import { useSingleFlight } from '../../../@generic/hook/use-single-flight.hook';
import { cn } from '../../../@generic/utils/cn.util';
import { toastOnFailure } from '../../../@generic/utils/toast-on-failure.util';
import { SettingsRow } from '../../../settings/components/settings-row/settings-row';
import { cloudSyncStatusAtom } from '../../constant/cloud-sync-status-atom.constant';
import { CloudSyncRowSelector } from '../cloud-sync-row/cloud-sync-row.selector';

export const CloudSyncRetryRow = () => {
    const { t } = useLingui();
    const { run, isLoading } = useSingleFlight();
    const { diagnostic } = useAtomValue(cloudSyncStatusAtom);

    const handlePress = () => {
        void run(
            Effect.flatMap(CloudSyncService, cloudSyncService => cloudSyncService.retry).pipe(
                toastOnFailure(t`Could not restart iCloud sync`)
            )
        );
    };

    const title = isLoading ? t`Syncing…` : t`Try again`;
    const reportBug = t`Report a bug or idea`;
    const subtitle = isDefined(diagnostic) ? (
        <Text className={cn('text-secondary-foreground', GROUPED_LIST_SUBTITLE_CLASSNAME)}>
            {t`If sync still fails, include this code in “${reportBug}”.`}
            {`\n${diagnostic.stage} · ${diagnostic.code}`}
        </Text>
    ) : null;

    return (
        <SettingsRow
            icon={UserIconNameEnum.RotateCcw}
            variant="ghost"
            title={title}
            subtitle={subtitle}
            {...(!isLoading && { onPress: handlePress })}
            testID={CloudSyncRowSelector.Retry}
        />
    );
};
