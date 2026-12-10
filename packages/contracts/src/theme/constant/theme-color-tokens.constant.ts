import { ColorRoleEnum } from '../enum/color-role.enum';
import { ColorRuleKindEnum } from '../enum/color-rule-kind.enum';
import { rgb } from '../utils/rgb.util';

import type { ColorSourceType } from '../type/color-source.type';

const BLACK = rgb(0, 0, 0);
const WHITE = rgb(255, 255, 255);

const PERCENT = { P3: 0.03, P8: 0.08, P12: 0.12, P15: 0.15, P17: 0.17, P25: 0.25, P40: 0.4, P45: 0.45, P85: 0.85, P92: 0.92 } as const;

const alpha = (source: ColorSourceType, value: number): ColorSourceType => ({ kind: ColorRuleKindEnum.ALPHA, source, alpha: value });

const mix = (source: ColorSourceType, target: ColorSourceType, amount: number): ColorSourceType => ({
    kind: ColorRuleKindEnum.MIX,
    source,
    target,
    amount
});

const readable = (source: ColorSourceType): ColorSourceType => ({
    kind: ColorRuleKindEnum.READABLE,
    source,
    against: ColorRoleEnum.BACKGROUND,
    minimumRatio: 4.5
});

const byScheme = (light: ColorSourceType, dark: ColorSourceType): ColorSourceType => ({ kind: ColorRuleKindEnum.BY_SCHEME, light, dark });

const hueFamily = (prefix: string, role: ColorRoleEnum): Record<string, ColorSourceType> => ({
    [`${prefix}-fill`]: role,
    [`${prefix}-foreground`]: readable(role),
    [`${prefix}-background`]: alpha(role, 0.1),
    [`${prefix}-corner`]: alpha(role, 0.2),
    [`${prefix}-tonal`]: mix(role, ColorRoleEnum.BACKGROUND, PERCENT.P85),
    [`${prefix}-tile`]: mix(role, BLACK, PERCENT.P25),
    [`${prefix}-tile-deep`]: mix(role, BLACK, PERCENT.P45),
    [`${prefix}-action`]: readable(role),
    [`${prefix}-action-foreground`]: { kind: ColorRuleKindEnum.ON, source: readable(role) }
});

const chartToken = (index: number, role: ColorRoleEnum): Record<string, ColorSourceType> => ({
    [`chart-${index}`]: role,
    [`chart-${index}-foreground`]: readable(role)
});

export const THEME_COLOR_TOKENS: Readonly<Record<string, ColorSourceType>> = {
    primary: ColorRoleEnum.TEXT,
    'secondary-foreground': ColorRoleEnum.TEXT_SECONDARY,
    surface: ColorRoleEnum.BACKGROUND,
    'grouped-surface': ColorRoleEnum.GROUPED_BACKGROUND,
    'sheet-surface': ColorRoleEnum.ELEVATED_SURFACE,
    'surface-separator': ColorRoleEnum.SEPARATOR,
    corner: ColorRoleEnum.BORDER,
    'surface-fill': ColorRoleEnum.FILL,
    'primary-reverse': ColorRoleEnum.BACKGROUND,
    'secondary-background': mix(ColorRoleEnum.BACKGROUND, ColorRoleEnum.TEXT, PERCENT.P3),
    'surface-row': alpha(ColorRoleEnum.TEXT, 0.05),
    'surface-row-opaque': mix(ColorRoleEnum.BACKGROUND, ColorRoleEnum.TEXT, 0.05),
    'surface-disc': byScheme(
        alpha(ColorRoleEnum.TEXT_SECONDARY, PERCENT.P15),
        mix(ColorRoleEnum.BACKGROUND, ColorRoleEnum.TEXT, PERCENT.P17)
    ),
    'grouped-surface-row': byScheme(ColorRoleEnum.ELEVATED_SURFACE, mix(ColorRoleEnum.BACKGROUND, ColorRoleEnum.TEXT, 0.05)),
    'grouped-surface-fill': byScheme(ColorRoleEnum.ELEVATED_SURFACE, ColorRoleEnum.FILL),
    'transaction-form-row': byScheme(ColorRoleEnum.ELEVATED_SURFACE, mix(ColorRoleEnum.BACKGROUND, ColorRoleEnum.TEXT, PERCENT.P8)),
    'transaction-detail-bar': byScheme(
        mix(ColorRoleEnum.BACKGROUND, ColorRoleEnum.TEXT, PERCENT.P3),
        mix(ColorRoleEnum.ELEVATED_SURFACE, ColorRoleEnum.BACKGROUND, 0.2)
    ),
    'sheet-grouped-surface': byScheme(ColorRoleEnum.GROUPED_BACKGROUND, ColorRoleEnum.ELEVATED_SURFACE),
    'sheet-grouped-row': byScheme(ColorRoleEnum.ELEVATED_SURFACE, mix(ColorRoleEnum.BACKGROUND, ColorRoleEnum.TEXT, PERCENT.P17)),
    'sheet-grouped-disc': byScheme(ColorRoleEnum.FILL, mix(ColorRoleEnum.ELEVATED_SURFACE, ColorRoleEnum.TEXT, PERCENT.P12)),
    'sheet-grouped-separator': byScheme(ColorRoleEnum.SEPARATOR, mix(ColorRoleEnum.ELEVATED_SURFACE, ColorRoleEnum.TEXT, PERCENT.P17)),
    'sheet-grouped-secondary': byScheme(ColorRoleEnum.TEXT_SECONDARY, mix(ColorRoleEnum.TEXT_SECONDARY, ColorRoleEnum.TEXT, 0.1)),
    'popover-surface': byScheme(ColorRoleEnum.ELEVATED_SURFACE, mix(ColorRoleEnum.BACKGROUND, ColorRoleEnum.TEXT, PERCENT.P17)),
    'popover-secondary': byScheme(
        mix(ColorRoleEnum.TEXT_SECONDARY, ColorRoleEnum.TEXT, PERCENT.P25),
        mix(ColorRoleEnum.TEXT_SECONDARY, ColorRoleEnum.TEXT, 0.5)
    ),
    'popover-border': alpha(ColorRoleEnum.TEXT, PERCENT.P17),
    'menu-scrim': byScheme(alpha(ColorRoleEnum.GROUPED_BACKGROUND, PERCENT.P92), alpha(ColorRoleEnum.BACKGROUND, PERCENT.P85)),
    'ghost-foreground': ColorRoleEnum.TEXT,
    'ghost-corner': alpha(ColorRoleEnum.TEXT, 0.2),
    'cta-background': ColorRoleEnum.TEXT,
    'cta-foreground': ColorRoleEnum.BACKGROUND,
    'cta-corner': ColorRoleEnum.TEXT,
    'cta-disabled-background': byScheme(
        mix(ColorRoleEnum.BACKGROUND, ColorRoleEnum.TEXT, 0.1),
        mix(ColorRoleEnum.BACKGROUND, ColorRoleEnum.TEXT, PERCENT.P17)
    ),
    'cta-disabled-foreground': byScheme(
        mix(ColorRoleEnum.TEXT_SECONDARY, ColorRoleEnum.TEXT, PERCENT.P40),
        mix(ColorRoleEnum.TEXT_SECONDARY, ColorRoleEnum.TEXT, 0.2)
    ),
    'tile-foreground': WHITE,
    ...hueFamily('default', ColorRoleEnum.ACCENT),
    ...hueFamily('positive', ColorRoleEnum.POSITIVE),
    ...hueFamily('destructive', ColorRoleEnum.NEGATIVE),
    ...hueFamily('warning', ColorRoleEnum.WARNING),
    ...hueFamily('dark-warning', ColorRoleEnum.ORANGE),
    ...hueFamily('cyan', ColorRoleEnum.CYAN),
    ...hueFamily('violet', ColorRoleEnum.VIOLET),
    ...hueFamily('pink', ColorRoleEnum.PINK),
    ...chartToken(1, ColorRoleEnum.CHART_1),
    ...chartToken(2, ColorRoleEnum.CHART_2),
    ...chartToken(3, ColorRoleEnum.CHART_3),
    ...chartToken(4, ColorRoleEnum.CHART_4),
    ...chartToken(5, ColorRoleEnum.CHART_5),
    ...chartToken(6, ColorRoleEnum.CHART_6)
};
