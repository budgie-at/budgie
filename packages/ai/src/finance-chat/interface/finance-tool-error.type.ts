import type { FinanceToolArgumentsError } from '../error/finance-tool-arguments.error';
import type { DbError } from '@budgie/contracts';

export type FinanceToolError = DbError | FinanceToolArgumentsError;
