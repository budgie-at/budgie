import { ColorRoleEnum } from '@budgie/contracts';
import { msg } from '@lingui/core/macro';

import type { MessageDescriptor } from '@lingui/core';

export const COLOR_ROLE_LABEL: Readonly<Record<ColorRoleEnum, MessageDescriptor>> = {
    [ColorRoleEnum.TEXT]: msg`Text`,
    [ColorRoleEnum.TEXT_SECONDARY]: msg`Secondary text`,
    [ColorRoleEnum.BACKGROUND]: msg`Background`,
    [ColorRoleEnum.GROUPED_BACKGROUND]: msg`Grouped background`,
    [ColorRoleEnum.ELEVATED_SURFACE]: msg`Elevated surface`,
    [ColorRoleEnum.SEPARATOR]: msg`Separator`,
    [ColorRoleEnum.BORDER]: msg`Border`,
    [ColorRoleEnum.FILL]: msg`Fill`,
    [ColorRoleEnum.ACCENT]: msg`Accent`,
    [ColorRoleEnum.POSITIVE]: msg`Positive`,
    [ColorRoleEnum.NEGATIVE]: msg`Negative`,
    [ColorRoleEnum.WARNING]: msg`Warning`,
    [ColorRoleEnum.ORANGE]: msg`Orange`,
    [ColorRoleEnum.CYAN]: msg`Cyan`,
    [ColorRoleEnum.VIOLET]: msg`Violet`,
    [ColorRoleEnum.PINK]: msg`Pink`,
    [ColorRoleEnum.CHART_1]: msg`Chart 1`,
    [ColorRoleEnum.CHART_2]: msg`Chart 2`,
    [ColorRoleEnum.CHART_3]: msg`Chart 3`,
    [ColorRoleEnum.CHART_4]: msg`Chart 4`,
    [ColorRoleEnum.CHART_5]: msg`Chart 5`,
    [ColorRoleEnum.CHART_6]: msg`Chart 6`
};
