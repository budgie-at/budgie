import { ThemePresetEnum } from '../enum/theme-preset.enum';

export const THEME_PRESET_NAMES: Readonly<Record<ThemePresetEnum, string>> = {
    [ThemePresetEnum.DEFAULT_SYSTEM]: 'Default',
    [ThemePresetEnum.DEFAULT_LIGHT]: 'Default Light',
    [ThemePresetEnum.DEFAULT_DARK]: 'Default Dark',
    [ThemePresetEnum.SAND]: 'Sand',
    [ThemePresetEnum.MINT]: 'Mint',
    [ThemePresetEnum.MIDNIGHT]: 'Midnight',
    [ThemePresetEnum.GRAPHITE]: 'Graphite',
    [ThemePresetEnum.HIGH_CONTRAST]: 'High contrast',
    [ThemePresetEnum.MONO]: 'Mono'
};
