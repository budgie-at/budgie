/* oxlint-disable lingui/no-unlocalized-strings */
import { ClassValue } from 'cn';

import { ColorPaletteVariant } from '../type/color-palette-variant.type';

export const BACKGROUND_COLOR_PALETTE: Record<ColorPaletteVariant, ClassValue> = {
    default: 'border-default-corner bg-default-background',
    destructive: 'border-destructive-corner bg-destructive-background',
    positive: 'border-positive-corner bg-positive-background',
    pink: 'border-pink-corner bg-pink-background',
    violet: 'border-violet-corner bg-violet-background',
    cyan: 'border-cyan-corner bg-cyan-background',
    warning: 'border-warning-corner bg-warning-background',
    'dark-warning': 'border-dark-warning-corner bg-dark-warning-background',
    ghost: 'border-corner bg-surface-row',
    secondary: 'border-corner bg-surface-row',
    primary: 'border-corner bg-primary-reverse',
    cta: 'border-cta-corner bg-cta-background'
};
