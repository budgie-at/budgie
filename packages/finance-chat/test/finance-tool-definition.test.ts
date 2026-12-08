import { Db, DbError } from '@budgie/contracts';
import { expect, layer } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { FinanceChatToolEnum } from '../src/engine/enum/finance-chat-tool.enum';

import {
    EXTRA_PROPERTY_SPENDING_INPUT,
    INVALID_SPENDING_INPUT,
    makeResult,
    makeSpendingTool,
    RECURRING_TOOL,
    VALID_SPENDING_INPUT
} from './harness/finance-tool-fixture';
import { TestDbLayer } from './test-context';

layer(TestDbLayer)('makeFinanceToolDefinition', it => {
    it('keeps the name and description of the tool', () => {
        const tool = makeSpendingTool(() => Effect.succeed(makeResult()));

        expect(tool.name).toBe(FinanceChatToolEnum.SPENDING_SUMMARY);
        expect(tool.description).toBe('Total spending and top groups for a period.');
    });

    it.effect('decodes the input with the parameters schema and passes typed arguments to run', () =>
        Effect.gen(function* () {
            const tool = makeSpendingTool(args => Effect.succeed(makeResult({ resolvedNames: [args.groupBy] })));

            const result = yield* tool.run(VALID_SPENDING_INPUT);

            expect(result.resolvedNames).toEqual(['CATEGORY']);
        })
    );

    it.effect('fails with SchemaError when the input does not match the schema', () =>
        Effect.gen(function* () {
            const tool = makeSpendingTool(() => Effect.succeed(makeResult()));

            const error = yield* Effect.flip(tool.run(INVALID_SPENDING_INPUT));

            expect(error._tag).toBe('SchemaError');
        })
    );

    it.effect('ignores properties the schema does not declare', () =>
        Effect.gen(function* () {
            const tool = makeSpendingTool(args => Effect.succeed(makeResult({ resolvedNames: [args.groupBy] })));

            const result = yield* tool.run(EXTRA_PROPERTY_SPENDING_INPUT);

            expect(result.resolvedNames).toEqual(['CATEGORY']);
        })
    );

    it.effect('accepts an empty object for a tool without arguments', () =>
        Effect.gen(function* () {
            const result = yield* RECURRING_TOOL.run({});

            expect(result.summary).toEqual([{ key: 'monthly total', value: '45.00 €' }]);
        })
    );

    it.effect('passes DbError from run through unchanged', () =>
        Effect.gen(function* () {
            const failure = DbError.make({ cause: 'boom' });
            const tool = makeSpendingTool(() => failure);

            const error = yield* Effect.flip(tool.run(VALID_SPENDING_INPUT));

            expect(error).toBe(failure);
        })
    );

    it.effect('runs the tool against the Db of the caller', () =>
        Effect.gen(function* () {
            const callerDb = yield* Db;
            const tool = makeSpendingTool(() =>
                Effect.map(Db, toolDb => makeResult({ resolvedNames: [toolDb === callerDb ? 'same-db' : 'other-db'] }))
            );

            const result = yield* tool.run(VALID_SPENDING_INPUT);

            expect(result.resolvedNames).toEqual(['same-db']);
        })
    );
});
