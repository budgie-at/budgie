import type { ColorRuleKindEnum } from '../enum/color-rule-kind.enum';
import type { ColorSourceType } from '../type/color-source.type';

export interface ReadableColorRuleInterface {
    readonly kind: ColorRuleKindEnum.READABLE;
    readonly source: ColorSourceType;
    readonly against: ColorSourceType;
    readonly minimumRatio: number;
}
