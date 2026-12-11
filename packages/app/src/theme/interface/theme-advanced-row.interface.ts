import type { ThemeAdvancedRowKindEnum } from '../enum/theme-advanced-row-kind.enum';

export interface ThemeAdvancedRowInterface {
    readonly kind: ThemeAdvancedRowKindEnum;
    readonly name: string;
}
