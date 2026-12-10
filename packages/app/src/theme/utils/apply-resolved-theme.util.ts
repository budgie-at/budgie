import { Appearance } from 'react-native';
import { Uniwind } from 'uniwind';

import { isDefined } from '@rnw-community/shared';

import { toUniwindVariables } from './to-uniwind-variables.util';

import type { ResolvedThemeInterface } from '@budgie/contracts';

export const applyResolvedTheme = (resolvedTheme: ResolvedThemeInterface): void => {
    Uniwind.setTheme(resolvedTheme.uniwindTheme);
    Appearance.setColorScheme(resolvedTheme.uniwindTheme === 'system' ? 'unspecified' : resolvedTheme.uniwindTheme);

    if (isDefined(resolvedTheme.light)) {
        Uniwind.updateCSSVariables('light', toUniwindVariables(resolvedTheme.light));
    }

    if (isDefined(resolvedTheme.dark)) {
        Uniwind.updateCSSVariables('dark', toUniwindVariables(resolvedTheme.dark));
    }
};
