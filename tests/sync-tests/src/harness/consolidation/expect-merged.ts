import { expect } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { testQueryService } from '../db/test-query-service';

export const parentIdOf = (id: number) => Effect.map(testQueryService.findTransactionById(id), row => row.consolidationParentTransactionId);

export const expectMerged = Effect.fnUntraced(function* (incomeId: number, transferId: number) {
    const mergedId = yield* parentIdOf(transferId);

    expect(isDefined(mergedId)).toBe(true);
    expect(yield* parentIdOf(incomeId)).toBe(mergedId);
});
