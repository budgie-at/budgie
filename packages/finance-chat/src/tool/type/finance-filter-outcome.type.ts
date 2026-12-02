import type { FinanceToolResultInterface } from '../../engine/interface/finance-tool-result.interface';
import type { TransactionFilterInterface } from '@budgie/contracts';

export type FinanceFilterOutcome =
    | {
          readonly isResolved: true;
          readonly filters: TransactionFilterInterface;
          readonly name: string | null;
          readonly unmatchedName: string | null;
      }
    | { readonly isResolved: false; readonly result: FinanceToolResultInterface };
