import type { ColorRuleKindEnum } from '../enum/color-rule-kind.enum';
import type { ColorSourceType } from '../type/color-source.type';

export interface OnColorRuleInterface {
    readonly kind: ColorRuleKindEnum.ON;
    readonly source: ColorSourceType;
}
