import type { FinanceToolFieldInterface } from './finance-tool-field.interface';

export interface FinanceToolResultInterface {
    readonly summary: readonly FinanceToolFieldInterface[];
    readonly rows: readonly (readonly FinanceToolFieldInterface[])[];
    readonly resolvedPeriod: string | null;
    readonly resolvedNames: readonly string[];
    readonly note: string | null;
}
