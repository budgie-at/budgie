import type { FinanceToolResultInterface } from '@budgie/ai';
import type { TransactionFilterInterface } from '@budgie/contracts';

export type FinanceFilterOutcome =
    | {
          readonly isResolved: true;
          readonly filters: TransactionFilterInterface;
          readonly name: string | null;
          readonly unmatchedName: string | null;
      }
    | { readonly isResolved: false; readonly result: FinanceToolResultInterface };
