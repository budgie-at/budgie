import { THEME_ROOT_FONT_SIZE_PX } from '@budgie/contracts';

import { isString } from '@rnw-community/shared';

const REM_VALUE = /^(-?\d+(?:\.\d+)?)rem$/u;

export const toUniwindVariables = (variables: Readonly<Record<string, string>>): Record<string, string | number> =>
    Object.fromEntries(
        Object.entries(variables).map(([name, value]) => {
            const remValue = REM_VALUE.exec(value)?.[1];

            return [name, isString(remValue) ? Number(remValue) * THEME_ROOT_FONT_SIZE_PX : value];
        })
    );
