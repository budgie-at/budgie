import { TransactionEntryPositionRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { explainQueryPlan, TestLayer } from '../../harness';

describe('market-data/position-query-plan', () => {
    it.effect('reads fees and transfer counterparts of each trade by transaction under the shipped planner statistics', () =>
        Effect.gen(function* () {
            const repository = yield* TransactionEntryPositionRepository;
            const plans = [
                yield* explainQueryPlan(repository.findInstrumentPositionEntries(1, 2)),
                yield* explainQueryPlan(repository.findInstrumentPositionEntriesByIds([1, 3], 2))
            ];

            for (const plan of plans) {
                for (const pattern of [/^(?:SCAN|SEARCH) fee\b/u, /^(?:SCAN|SEARCH) opposite\b/u]) {
                    const lookups = plan.filter(detail => pattern.test(detail));

                    expect(lookups).not.toEqual([]);
                    expect(lookups.filter(detail => !/^SEARCH .*\(transaction_id=\?/u.test(detail))).toEqual([]);
                }
            }
        }).pipe(Effect.provide(TestLayer))
    );
});
