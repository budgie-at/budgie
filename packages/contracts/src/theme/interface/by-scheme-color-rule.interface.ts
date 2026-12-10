import type { ColorRuleKindEnum } from '../enum/color-rule-kind.enum';
import type { ColorSourceType } from '../type/color-source.type';

export interface BySchemeColorRuleInterface {
    readonly kind: ColorRuleKindEnum.BY_SCHEME;
    readonly light: ColorSourceType;
    readonly dark: ColorSourceType;
}
