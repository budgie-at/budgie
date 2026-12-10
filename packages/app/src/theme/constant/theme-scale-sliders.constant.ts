import { msg } from '@lingui/core/macro';

import type { ThemeScaleSliderConfigInterface } from '../interface/theme-scale-slider-config.interface';
import type { ThemeScaleKeyType } from '../type/theme-scale-key.type';

export const THEME_SCALE_SLIDERS: Readonly<Record<ThemeScaleKeyType, ThemeScaleSliderConfigInterface>> = {
    radius: {
        key: 'radius',
        title: msg`Shape`,
        lowCaption: msg`Sharp`,
        highCaption: msg`Round`,
        minimum: 0,
        maximum: 2,
        step: 0.1
    },
    spacing: {
        key: 'spacing',
        title: msg`Density`,
        lowCaption: msg`Compact`,
        highCaption: msg`Comfortable`,
        minimum: 0.85,
        maximum: 1.25,
        step: 0.05
    },
    text: {
        key: 'text',
        title: msg`Text size`,
        lowCaption: msg`Small`,
        highCaption: msg`Large`,
        minimum: 0.85,
        maximum: 1.3,
        step: 0.05
    }
};
