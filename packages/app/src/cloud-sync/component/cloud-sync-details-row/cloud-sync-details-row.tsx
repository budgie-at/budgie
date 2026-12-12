import { CloudSyncErrorReasonEnum } from '@budgie/cloud-sync';
import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { Alert, Linking } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { useIsAccessibilityTextSize } from '../../../@generic/hook/use-is-accessibility-text-size.hook';
import { useSingleFlight } from '../../../@generic/hook/use-single-flight.hook';
import { toastOnFailure } from '../../../@generic/utils/toast-on-failure.util';
import { SettingsActionRow } from '../../../settings/components/settings-action-row/settings-action-row';
import { CloudSyncRowSelector } from '../cloud-sync-row/cloud-sync-row.selector';

import type { CloudSyncStatusInterface } from '@budgie/cloud-sync';

type Props = Pick<CloudSyncStatusInterface, 'diagnostic' | 'errorReason'>;

export const CloudSyncDetailsRow = ({ diagnostic, errorReason }: Props) => {
    const { t } = useLingui();
    const { run } = useSingleFlight();
    const isAccessibilityTextSize = useIsAccessibilityTextSize();

    if (
        !isDefined(diagnostic) ||
        errorReason === CloudSyncErrorReasonEnum.NETWORK_UNAVAILABLE ||
        errorReason === CloudSyncErrorReasonEnum.ICLOUD_BUSY
    ) {
        return null;
    }

    const title = t`Sync details`;
    const code = `${diagnostic.stage} · ${diagnostic.code}`;
    const handleReport = () => {
        const url = `https://github.com/budgie-at/budgie/issues/new?template=bug_report.yml&summary=${encodeURIComponent(code)}`;

        void run(Effect.promise(() => Linking.openURL(url)).pipe(toastOnFailure(t`Could not open the link`, t`Try again`)));
    };
    const handlePress = () => {
        const guidance =
            errorReason === CloudSyncErrorReasonEnum.ACCOUNT_NEEDS_ATTENTION
                ? t`Check that both devices use the same Apple Account, then try again.`
                : t`Try again later. If sync still fails, report the issue.`;
        const displayCode = code.replaceAll(isAccessibilityTextSize ? /[A-Z]{4}(?=[A-Z])|_/gu : /_/gu, '$&\u200B');
        const disclosure = t`GitHub opens with only this code. Nothing is posted until you submit.`;

        Alert.alert(title, `${guidance}\n\n${disclosure}\n\n${displayCode}`, [
            { text: t`Cancel`, style: 'cancel' },
            { text: t`Report a bug`, onPress: handleReport }
        ]);
    };

    return <SettingsActionRow icon={UserIconNameEnum.Info} title={title} onPress={handlePress} testID={CloudSyncRowSelector.Details} />;
};
