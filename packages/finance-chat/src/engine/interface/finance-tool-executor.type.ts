import type { FinanceToolError } from './finance-tool-error.type';
import type { Db } from '@budgie/contracts';
import type * as Effect from 'effect/Effect';

export type FinanceToolExecutor = (name: string, argumentsJson: string) => Effect.Effect<string, FinanceToolError, Db>;
