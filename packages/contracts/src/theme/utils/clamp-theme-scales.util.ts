import type { ThemeScalesInterface } from '../interface/theme-scales.interface';

const THEME_SCALE_LIMITS = {
    spacing: { minimum: 0.85, maximum: 1.25 },
    radius: { minimum: 0, maximum: 2 },
    text: { minimum: 0.85, maximum: 1.3 }
} as const;

const clamp = (value: number, limits: { readonly minimum: number; readonly maximum: number }): number =>
    Math.min(limits.maximum, Math.max(limits.minimum, value));

export const clampThemeScales = (scales: ThemeScalesInterface): ThemeScalesInterface => ({
    ...scales,
    spacing: clamp(scales.spacing, THEME_SCALE_LIMITS.spacing),
    radius: clamp(scales.radius, THEME_SCALE_LIMITS.radius),
    text: clamp(scales.text, THEME_SCALE_LIMITS.text)
});
