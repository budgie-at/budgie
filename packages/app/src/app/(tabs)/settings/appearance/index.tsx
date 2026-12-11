import { ThemePresetEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { CollapsibleChromePage } from '../../../../@generic/component/collapsible-chrome-page/collapsible-chrome-page';
import { GoBackButton } from '../../../../@generic/component/go-back-button/go-back-button';
import { GroupedSurface } from '../../../../@generic/component/grouped-surface/grouped-surface';
import { useSetting } from '../../../../settings/hook/use-setting.hook';
import { goBackToSettings } from '../../../../settings/utils/go-back-to-settings.util';
import { CustomizeThemeSection } from '../../../../theme/component/customize-theme-section/customize-theme-section';
import { MyThemesSection } from '../../../../theme/component/my-themes-section/my-themes-section';
import { ThemePresetSection } from '../../../../theme/component/theme-preset-section/theme-preset-section';

import { AppearancePageSelector } from './appearance-page.selector';

const DEFAULT_THEME_PRESET_KEYS = [ThemePresetEnum.DEFAULT_SYSTEM, ThemePresetEnum.DEFAULT_LIGHT, ThemePresetEnum.DEFAULT_DARK] as const;

const TEMPLATE_THEME_PRESET_KEYS = [
    ThemePresetEnum.SAND,
    ThemePresetEnum.MINT,
    ThemePresetEnum.HIGH_CONTRAST,
    ThemePresetEnum.MONO,
    ThemePresetEnum.MIDNIGHT,
    ThemePresetEnum.GRAPHITE
] as const;

export default function AppearancePage() {
    const { t } = useLingui();
    const activeThemeKey = useSetting('activeThemeKey');
    const activeCustomThemeId = useSetting('activeCustomThemeId');
    const selectedPresetKey = isDefined(activeCustomThemeId) ? null : activeThemeKey;

    return (
        <GroupedSurface>
            <CollapsibleChromePage
                title={t`Appearance`}
                leading={<GoBackButton onPress={goBackToSettings} />}
                testID={AppearancePageSelector.Container}
            >
                <View className="gap-y-5xl pb-5xl">
                    <CustomizeThemeSection />
                    <ThemePresetSection title={t`Default`} presetKeys={DEFAULT_THEME_PRESET_KEYS} selectedKey={selectedPresetKey} />
                    <ThemePresetSection title={t`Templates`} presetKeys={TEMPLATE_THEME_PRESET_KEYS} selectedKey={selectedPresetKey} />
                    <MyThemesSection selectedThemeId={activeCustomThemeId} />
                </View>
            </CollapsibleChromePage>
        </GroupedSurface>
    );
}
