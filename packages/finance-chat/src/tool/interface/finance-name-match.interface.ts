import type { FinanceNameSourceEnum } from '../enum/finance-name-source.enum';

export interface FinanceNameMatchInterface {
    readonly source: FinanceNameSourceEnum;
    readonly id: number;
    readonly title: string;
    readonly isExact: boolean;
}
