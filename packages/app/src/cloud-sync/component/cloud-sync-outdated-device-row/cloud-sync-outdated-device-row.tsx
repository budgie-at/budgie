import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';

import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { SettingsRowIcon } from '../../../settings/components/settings-row-icon/settings-row-icon';
import { useHasOutdatedSyncDeviceQuery } from '../../query/use-has-outdated-sync-device.query';
import { CloudSyncRowSelector } from '../cloud-sync-row/cloud-sync-row.selector';

export const CloudSyncOutdatedDeviceRow = () => {
    const { t } = useLingui();

    if (!useHasOutdatedSyncDeviceQuery()) {
        return null;
    }

    return (
        <GroupedListRow
            left={<SettingsRowIcon icon={UserIconNameEnum.TriangleAlert} variant="ghost" />}
            title={t`Update Budgie on your other device`}
            subtitle={t`It has an older version. Until you update it, transfer fees and balances may keep changing.`}
            testID={CloudSyncRowSelector.OutdatedDevice}
        />
    );
};
