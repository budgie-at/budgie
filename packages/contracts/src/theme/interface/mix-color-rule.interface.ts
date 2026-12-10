import type { ColorRuleKindEnum } from '../enum/color-rule-kind.enum';
import type { ColorSourceType } from '../type/color-source.type';

export interface MixColorRuleInterface {
    readonly kind: ColorRuleKindEnum.MIX;
    readonly source: ColorSourceType;
    readonly target: ColorSourceType;
    readonly amount: number;
}
