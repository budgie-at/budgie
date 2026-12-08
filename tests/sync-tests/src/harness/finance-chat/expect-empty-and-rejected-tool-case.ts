import { expect } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { seedFinanceSnapshotFixture } from '../finance-query/seed-finance-snapshot-fixture';

import type { FinanceToolResultInterface } from '@budgie/finance-chat';

export const expectEmptyAndRejectedToolCase = Effect.fnUntraced(function* <Failure, Requirements>(
    run: (args: unknown) => Effect.Effect<FinanceToolResultInterface, Failure, Requirements>,
    emptyArgs: unknown,
    rejectedArgs: unknown
) {
    yield* seedFinanceSnapshotFixture();

    const empty = yield* run(emptyArgs);
    const rejected = yield* Effect.flip(run(rejectedArgs));

    expect(empty.rows).toEqual([]);
    expect(empty.note).toContain('Nothing was found');
    expect(rejected).toHaveProperty('_tag', 'SchemaError');

    return empty;
});
