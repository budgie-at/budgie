import type { ColorRuleKindEnum } from '../enum/color-rule-kind.enum';
import type { ColorSourceType } from '../type/color-source.type';

export interface AlphaColorRuleInterface {
    readonly kind: ColorRuleKindEnum.ALPHA;
    readonly source: ColorSourceType;
    readonly alpha: number;
}
