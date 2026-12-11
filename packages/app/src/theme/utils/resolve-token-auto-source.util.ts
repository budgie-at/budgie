import { ColorRuleKindEnum, THEME_COLOR_TOKENS } from '@budgie/contracts';

import { isDefined, isString } from '@rnw-community/shared';

import type { ColorRoleEnum, ColorSourceType } from '@budgie/contracts';

const firstRole = (source: ColorSourceType): ColorRoleEnum | null => {
    if (isString(source)) {
        return source;
    }

    if (!('kind' in source)) {
        return null;
    }

    return source.kind === ColorRuleKindEnum.BY_SCHEME ? firstRole(source.light) : firstRole(source.source);
};

export const resolveTokenAutoSource = (tokenName: string): ColorRoleEnum | null => {
    const source = THEME_COLOR_TOKENS[tokenName];

    return isDefined(source) ? firstRole(source) : null;
};
