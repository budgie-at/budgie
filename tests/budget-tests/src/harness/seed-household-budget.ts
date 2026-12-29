import * as Effect from 'effect/Effect';

import { createTestBudget } from './create-test-budget';
import { testDb } from './test-context';

export const seedHouseholdBudget = Effect.gen(function* () {
    const { id } = yield* createTestBudget();

    yield* testDb.$client.unsafe("UPDATE budgets SET sync_zone = 'household' WHERE id = ?", [id]);

    return id;
});
