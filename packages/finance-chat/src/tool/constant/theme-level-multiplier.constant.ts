import { ThemeDensityLevelEnum } from '../enum/theme-density-level.enum';
import { ThemeRadiusLevelEnum } from '../enum/theme-radius-level.enum';
import { ThemeTextSizeLevelEnum } from '../enum/theme-text-size-level.enum';

export const THEME_RADIUS_MULTIPLIER: Readonly<Record<ThemeRadiusLevelEnum, number>> = {
    [ThemeRadiusLevelEnum.SHARP]: 0.3,
    [ThemeRadiusLevelEnum.DEFAULT]: 1,
    [ThemeRadiusLevelEnum.ROUND]: 1.6
};

export const THEME_DENSITY_MULTIPLIER: Readonly<Record<ThemeDensityLevelEnum, number>> = {
    [ThemeDensityLevelEnum.COMPACT]: 0.9,
    [ThemeDensityLevelEnum.DEFAULT]: 1,
    [ThemeDensityLevelEnum.COMFORTABLE]: 1.15
};

export const THEME_TEXT_SIZE_MULTIPLIER: Readonly<Record<ThemeTextSizeLevelEnum, number>> = {
    [ThemeTextSizeLevelEnum.SMALL]: 0.9,
    [ThemeTextSizeLevelEnum.DEFAULT]: 1,
    [ThemeTextSizeLevelEnum.LARGE]: 1.15
};
