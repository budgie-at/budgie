import { TransactionEntryPositionRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { explainQueryPlan, TestLayer } from '../../harness';

const ENTRY_LOOKUP_PATTERN = /^(?:SCAN|SEARCH) (?:fee|opposite)\b/u;
const TRANSACTION_LOOKUP_PATTERN = /^SEARCH (?:fee|opposite) .*\(transaction_id=\?/u;

describe('market-data/position-query-plan', () => {
    it.effect('reads fees and transfer counterparts of each trade by transaction under the shipped planner statistics', () =>
        Effect.gen(function* () {
            const repository = yield* TransactionEntryPositionRepository;
            const plan = [
                ...(yield* explainQueryPlan(repository.findInstrumentPositionEntries(1, 2))),
                ...(yield* explainQueryPlan(repository.findInstrumentPositionEntriesByIds([1, 3], 2)))
            ];
            const entryLookups = plan.filter(detail => ENTRY_LOOKUP_PATTERN.test(detail));

            expect(entryLookups.some(detail => detail.startsWith('SEARCH fee '))).toBe(true);
            expect(entryLookups.filter(detail => !TRANSACTION_LOOKUP_PATTERN.test(detail))).toEqual([]);
        }).pipe(Effect.provide(TestLayer))
    );
});
