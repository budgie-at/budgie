import type { FinanceToolFieldInterface } from './finance-tool-field.interface';
import type { DateRangeInterface, ThemeUndoInterface } from '@budgie/contracts';

export interface FinanceToolResultInterface {
    readonly summary: readonly FinanceToolFieldInterface[];
    readonly rows: readonly (readonly FinanceToolFieldInterface[])[];
    readonly resolvedPeriod: string | null;
    readonly periods: readonly DateRangeInterface[];
    readonly resolvedNames: readonly string[];
    readonly note: string | null;
    readonly themeUndo?: ThemeUndoInterface;
}
