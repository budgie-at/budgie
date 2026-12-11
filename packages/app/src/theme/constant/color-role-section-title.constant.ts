import { msg } from '@lingui/core/macro';

import { ColorRoleSectionEnum } from '../enum/color-role-section.enum';

import type { MessageDescriptor } from '@lingui/core';

export const COLOR_ROLE_SECTION_TITLE: Readonly<Record<ColorRoleSectionEnum, MessageDescriptor>> = {
    [ColorRoleSectionEnum.TEXT_AND_SURFACES]: msg`Text & surfaces`,
    [ColorRoleSectionEnum.ACCENT_AND_STATUS]: msg`Accent & status`,
    [ColorRoleSectionEnum.CATEGORIES]: msg`Categories`,
    [ColorRoleSectionEnum.CHARTS]: msg`Charts`
};
