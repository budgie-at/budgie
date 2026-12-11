import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';

import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { AppearancePageSelector } from '../../../app/(tabs)/settings/appearance/appearance-page.selector';
import { SettingsRowAccessory } from '../../../settings/components/settings-row-accessory/settings-row-accessory';
import { SettingsRow } from '../../../settings/components/settings-row/settings-row';
import { runUiThemeAction } from '../../utils/run-ui-theme-action.util';

const handleNavigateToEditor = () => void router.push('/settings/appearance/editor');

export const CustomizeThemeSection = () => {
    const { t } = useLingui();

    const handleRandomTheme = () => {
        runUiThemeAction(uiThemeService => uiThemeService.createRandom(t`Random theme`), t`Could not create a theme`);
    };

    return (
        <GroupedListSection footer={t`Editing a built-in theme or generating a random one saves it as a new theme.`}>
            <SettingsRow
                icon={UserIconNameEnum.SlidersHorizontal}
                variant="ghost"
                title={t`Customize`}
                right={<SettingsRowAccessory />}
                onPress={handleNavigateToEditor}
                testID={AppearancePageSelector.CustomizeCard}
            />
            <SettingsRow
                icon={UserIconNameEnum.Shuffle}
                variant="ghost"
                title={t`Random theme`}
                onPress={handleRandomTheme}
                testID={AppearancePageSelector.RandomThemeCard}
            />
        </GroupedListSection>
    );
};
