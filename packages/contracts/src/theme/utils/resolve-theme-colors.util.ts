import { isString } from '@rnw-community/shared';

import { THEME_COLOR_TOKENS } from '../constant/theme-color-tokens.constant';
import { ColorRoleEnum } from '../enum/color-role.enum';
import { ColorRuleKindEnum } from '../enum/color-rule-kind.enum';

import { contrastRatio } from './contrast-ratio.util';
import { mixColors } from './mix-colors.util';
import { relativeLuminance } from './relative-luminance.util';
import { rgb } from './rgb.util';

import type { RgbaColorInterface } from '../interface/rgba-color.interface';
import type { ThemePaletteInterface } from '../interface/theme-palette.interface';
import type { ColorSourceType } from '../type/color-source.type';

const BLACK = rgb(0, 0, 0);
const WHITE = rgb(255, 255, 255);
const READABLE_STEP = 0.05;
const DARK_LUMINANCE_THRESHOLD = 0.5;

const formatColor = ({ red, green, blue, alpha }: RgbaColorInterface): string => {
    const channels = `${Math.round(red)}, ${Math.round(green)}, ${Math.round(blue)}`;

    return alpha >= 1 ? `rgb(${channels})` : `rgba(${channels}, ${Number(alpha.toFixed(3))})`;
};

const makeReadable = (color: RgbaColorInterface, against: RgbaColorInterface, minimumRatio: number): RgbaColorInterface => {
    const opaque = { ...color, alpha: 1 };
    const towards = relativeLuminance(against) > DARK_LUMINANCE_THRESHOLD ? BLACK : WHITE;
    const steps = Array.from({ length: Math.round(1 / READABLE_STEP) + 1 }, (_, index) =>
        mixColors(opaque, towards, index * READABLE_STEP)
    );

    return steps.find(candidate => contrastRatio(candidate, against) >= minimumRatio) ?? towards;
};

export const resolveThemeColors = (palette: ThemePaletteInterface): Record<string, string> => {
    const isDark = relativeLuminance(palette.roles[ColorRoleEnum.BACKGROUND]) < DARK_LUMINANCE_THRESHOLD;

    const evaluate = (source: ColorSourceType): RgbaColorInterface => {
        if (isString(source)) {
            return palette.roles[source];
        }

        if (!('kind' in source)) {
            return source;
        }

        switch (source.kind) {
            case ColorRuleKindEnum.ALPHA: {
                const color = evaluate(source.source);

                return { ...color, alpha: color.alpha * source.alpha };
            }
            case ColorRuleKindEnum.MIX:
                return mixColors(evaluate(source.source), evaluate(source.target), source.amount);
            case ColorRuleKindEnum.READABLE:
                return makeReadable(evaluate(source.source), evaluate(source.against), source.minimumRatio);
            case ColorRuleKindEnum.ON: {
                const color = evaluate(source.source);

                return contrastRatio(WHITE, color) >= contrastRatio(BLACK, color) ? WHITE : BLACK;
            }
            case ColorRuleKindEnum.BY_SCHEME:
                return evaluate(isDark ? source.dark : source.light);
            default:
                return source;
        }
    };

    return Object.fromEntries(
        Object.entries(THEME_COLOR_TOKENS).map(([name, source]) => [
            `--color-${name}`,
            formatColor(palette.overrides[name] ?? evaluate(source))
        ])
    );
};
