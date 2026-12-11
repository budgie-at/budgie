import type { ThemeSystemPresetInterface } from '../interface/theme-system-preset.interface';
import type { ThemePresetType } from '../type/theme-preset.type';

export const isThemeSystemPreset = (preset: ThemePresetType): preset is ThemeSystemPresetInterface => 'light' in preset;
