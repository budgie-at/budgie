import { isDefined } from '@rnw-community/shared';

import { THEME_PRESET_NAMES } from '../constant/theme-preset-names.constant';

import { decodeStoredPalette } from './decode-stored-palette.util';
import { resolvePresetMode } from './resolve-preset-mode.util';
import { resolvePresetPalette } from './resolve-preset-palette.util';

import type { UiThemeEntityInterface } from '../../ui-theme/entity/ui-theme-entity.interface';
import type { ThemeModeEnum } from '../enum/theme-mode.enum';
import type { ThemePresetEnum } from '../enum/theme-preset.enum';
import type { ActiveThemeInterface } from '../interface/active-theme.interface';

export const selectActivePalette = (
    activeThemeKey: ThemePresetEnum,
    activeCustomTheme: Pick<UiThemeEntityInterface, 'id' | 'name' | 'basePresetKey' | 'mode' | 'palette'> | null,
    systemMode: ThemeModeEnum
): ActiveThemeInterface => {
    if (isDefined(activeCustomTheme)) {
        return {
            selection: { customThemeId: activeCustomTheme.id },
            name: activeCustomTheme.name,
            mode: activeCustomTheme.mode,
            palette: decodeStoredPalette(activeCustomTheme.palette, activeCustomTheme.basePresetKey, activeCustomTheme.mode)
        };
    }

    const mode = resolvePresetMode(activeThemeKey, systemMode);

    return {
        selection: { presetKey: activeThemeKey },
        name: THEME_PRESET_NAMES[activeThemeKey],
        mode,
        palette: resolvePresetPalette(activeThemeKey, mode)
    };
};
