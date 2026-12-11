import type { ThemeScaleKeyType } from '../type/theme-scale-key.type';

export const resolveScaleStepKey = (stepName: string): ThemeScaleKeyType => {
    if (stepName.startsWith('radius-')) {
        return 'radius';
    }

    if (stepName.startsWith('text-')) {
        return 'text';
    }

    return 'spacing';
};
