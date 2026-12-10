import { UiThemeService, resolveActiveTheme } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';

import { AppearancePageSelector } from '../../../app/(tabs)/settings/appearance/appearance-page.selector';
import { THEME_PRESET_TITLE } from '../../constant/theme-preset-title.constant';
import { runUiThemeAction } from '../../utils/run-ui-theme-action.util';
import { ThemeCardTitle } from '../theme-card-title/theme-card-title';
import { ThemePreviewCard } from '../theme-preview-card/theme-preview-card';

import type { ThemePresetEnum } from '@budgie/contracts';

interface Props {
    readonly presetKey: ThemePresetEnum;
    readonly isSelected: boolean;
}

export const PresetThemeCard = ({ presetKey, isSelected }: Props) => {
    const { t } = useLingui();
    const title = t(THEME_PRESET_TITLE[presetKey]);
    const resolved = resolveActiveTheme({ activeThemeKey: presetKey, activeCustomThemeId: null }, null);

    const handlePress = () => {
        runUiThemeAction(
            Effect.flatMap(UiThemeService, uiThemeService => uiThemeService.select({ presetKey })),
            t`Could not change theme`
        );
    };

    return (
        <ThemePreviewCard
            title={<ThemeCardTitle title={title} />}
            accessibilityLabel={title}
            resolved={resolved}
            isSelected={isSelected}
            onPress={handlePress}
            testID={AppearancePageSelector.Theme(presetKey)}
        />
    );
};
