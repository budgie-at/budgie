import type { ParsedAmountTextInterface } from './parsed-amount-text.interface';

export interface EditedAmountTextInterface extends ParsedAmountTextInterface {
    readonly caret: number;
}
