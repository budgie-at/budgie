import type { YieldListItemKindEnum } from '../enum/yield-list-item-kind.enum';

export interface YieldListMoreItemInterface {
    readonly kind: YieldListItemKindEnum.MORE;
    readonly id: string;
    readonly count: number;
}
