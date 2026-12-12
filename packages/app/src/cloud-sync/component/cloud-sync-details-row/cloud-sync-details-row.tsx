import { CloudSyncErrorReasonEnum } from '@budgie/cloud-sync';
import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { Alert, Linking } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { useSingleFlight } from '../../../@generic/hook/use-single-flight.hook';
import { toastOnFailure } from '../../../@generic/utils/toast-on-failure.util';
import { SettingsRowAccessory } from '../../../settings/components/settings-row-accessory/settings-row-accessory';
import { SettingsRowIcon } from '../../../settings/components/settings-row-icon/settings-row-icon';
import { SettingsRowAccessoryKindEnum } from '../../../settings/enum/settings-row-accessory-kind.enum';
import { CloudSyncRowSelector } from '../cloud-sync-row/cloud-sync-row.selector';

import type { CloudSyncStatusInterface } from '@budgie/cloud-sync';

interface Props extends Pick<CloudSyncStatusInterface, 'diagnostic' | 'errorReason'> {
    readonly disabled: boolean;
}

export const CloudSyncDetailsRow = ({ diagnostic, errorReason, disabled }: Props) => {
    const { t } = useLingui();
    const { run } = useSingleFlight();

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
        const displayCode = code.toLowerCase().replaceAll('_', ' ');
        const disclosure = t`GitHub opens with only this code. Nothing is posted until you submit.`;

        Alert.alert(title, `${guidance}\n\n${disclosure}\n\n${displayCode}`, [
            { text: t`Cancel`, style: 'cancel' },
            { text: t`Report a bug`, onPress: handleReport }
        ]);
    };

    const pressableProps = { disabled, accessibilityState: { disabled } };

    return (
        <GroupedListRow
            left={<SettingsRowIcon icon={UserIconNameEnum.Info} variant="ghost" />}
            title={title}
            right={<SettingsRowAccessory kind={SettingsRowAccessoryKindEnum.ACTION} />}
            onPress={handlePress}
            pressableProps={pressableProps}
            testID={CloudSyncRowSelector.Details}
        />
    );
};
