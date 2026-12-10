import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';
import { View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { SettingsPageSelector } from '../../../app/(tabs)/settings/settings-page.selector';
import { THEME_PRESET_TITLE } from '../../../theme/constant/theme-preset-title.constant';
import { useCustomThemesQuery } from '../../../theme/query/use-custom-themes.query';
import { useSetting } from '../../hook/use-setting.hook';
import { SettingsRowAccessory } from '../settings-row-accessory/settings-row-accessory';
import { SettingsRow } from '../settings-row/settings-row';

const handleNavigateToAppearance = () => void router.push('/settings/appearance');

export const AppearanceRow = () => {
    const { t } = useLingui();
    const activeThemeKey = useSetting('activeThemeKey');
    const activeCustomThemeId = useSetting('activeCustomThemeId');
    const customThemes = useCustomThemesQuery();

    const activeCustomTheme = customThemes.find(theme => theme.id === activeCustomThemeId);
    const isCustomThemeLoading = isDefined(activeCustomThemeId) && !isDefined(activeCustomTheme);
    const themeName = isDefined(activeCustomTheme) ? activeCustomTheme.name : t(THEME_PRESET_TITLE[activeThemeKey]);
    const valueProps = isCustomThemeLoading ? {} : { value: themeName };
    const accessory = (
        <View className="shrink flex-row items-center gap-x-md">
            <View className="h-[18px] w-[18px] rounded-full border border-corner bg-default-fill" />
            <SettingsRowAccessory {...valueProps} isLoading={isCustomThemeLoading} testID={SettingsPageSelector.AppearanceValue} />
        </View>
    );

    return (
        <SettingsRow
            icon={UserIconNameEnum.Palette}
            variant="ghost"
            title={t`Appearance`}
            right={accessory}
            onPress={handleNavigateToAppearance}
            testID={SettingsPageSelector.AppearanceCard}
        />
    );
};
