import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';

import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { AppearancePageSelector } from '../../../app/(tabs)/settings/appearance/appearance-page.selector';
import { SettingsRowAccessory } from '../../../settings/components/settings-row-accessory/settings-row-accessory';
import { SettingsRow } from '../../../settings/components/settings-row/settings-row';

const handleNavigateToEditor = () => void router.push('/settings/appearance/editor');

export const CustomizeThemeSection = () => {
    const { t } = useLingui();

    return (
        <GroupedListSection footer={t`Editing a built-in theme saves your changes as a new theme.`}>
            <SettingsRow
                icon={UserIconNameEnum.SlidersHorizontal}
                variant="ghost"
                title={t`Customize`}
                right={<SettingsRowAccessory />}
                onPress={handleNavigateToEditor}
                testID={AppearancePageSelector.CustomizeCard}
            />
        </GroupedListSection>
    );
};
