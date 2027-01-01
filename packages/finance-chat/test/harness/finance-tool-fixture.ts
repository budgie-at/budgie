import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { FinancePeriodSchema } from '../../src/engine/constant/finance-period-schema.constant';
import { FinanceChatToolEnum } from '../../src/engine/enum/finance-chat-tool.enum';
import { makeFinanceToolDefinition } from '../../src/engine/utils/make-finance-tool-definition.util';

import type { FinanceToolResultInterface } from '../../src/engine/interface/finance-tool-result.interface';
import type { Db, DbError } from '@budgie/contracts';

const SPENDING_PARAMETERS = Schema.Struct({
    period: FinancePeriodSchema,
    groupBy: Schema.Literals(['CATEGORY', 'MERCHANT'])
});

export const VALID_SPENDING_INPUT = { period: 'LAST_MONTH', groupBy: 'CATEGORY' };

export const INVALID_SPENDING_INPUT = { period: 'TOMORROW', groupBy: 'CATEGORY' };

export const EXTRA_PROPERTY_SPENDING_INPUT = { period: 'LAST_MONTH', groupBy: 'CATEGORY', currency: 'USD' };

export const VALID_SPENDING_ARGUMENTS = '{"period":"LAST_MONTH","groupBy":"CATEGORY"}';

export const INVALID_SPENDING_ARGUMENTS = '{"period":"TOMORROW","groupBy":"CATEGORY"}';

export const makeResult = (overrides: Partial<FinanceToolResultInterface> = {}): FinanceToolResultInterface => ({
    summary: [{ key: 'total', value: '1,234.50 €' }],
    rows: [],
    resolvedPeriod: '2025-10',
    periods: [],
    resolvedNames: [],
    note: null,
    visual: null,
    ...overrides
});

export const makeSpendingTool = (run: (args: typeof SPENDING_PARAMETERS.Type) => Effect.Effect<FinanceToolResultInterface, DbError, Db>) =>
    makeFinanceToolDefinition(
        FinanceChatToolEnum.SPENDING_SUMMARY,
        'Total spending and top groups for a period.',
        SPENDING_PARAMETERS,
        run
    );

export const SPENDING_TOOL = makeSpendingTool(() => Effect.succeed(makeResult()));

export const RECURRING_TOOL = makeFinanceToolDefinition(
    FinanceChatToolEnum.RECURRING_CHARGES,
    'Detected recurring charges and their monthly total.',
    Schema.Struct({}),
    () => Effect.succeed(makeResult({ summary: [{ key: 'monthly total', value: '45.00 €' }], resolvedPeriod: null }))
);

const NamedFieldSchema = Schema.Struct({ value: Schema.String }).annotate({ identifier: 'NamedField' });

export const REFERENCING_TOOL = makeFinanceToolDefinition(
    FinanceChatToolEnum.BUDGET_STATUS,
    'A tool whose schema needs a reference.',
    Schema.Struct({ first: NamedFieldSchema, second: NamedFieldSchema }),
    () => Effect.succeed(makeResult())
);

export const STRING_TOOL = makeFinanceToolDefinition(
    FinanceChatToolEnum.ACCOUNT_BALANCES,
    'A tool whose parameters are not an object.',
    Schema.String,
    () => Effect.succeed(makeResult())
);
