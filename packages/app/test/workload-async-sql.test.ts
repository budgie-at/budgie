import * as SqliteClient from '@effect/sql-sqlite-react-native/SqliteClient';
import { describe, expect, it } from '@effect/vitest';
import { vi } from 'bun:test';
import * as Effect from 'effect/Effect';

import { Workload } from '../src/@generic/service/workload.service';

vi.mock('@op-engineering/op-sqlite', () => ({ open: vi.fn() }));

describe('Workload', () => {
    it.effect('runs the SQL of user and foreground work off the JavaScript thread', () =>
        Effect.gen(function* () {
            const workload = yield* Workload;
            const isAsync = Effect.service(SqliteClient.AsyncQuery);

            expect(yield* isAsync).toBe(false);
            expect(yield* workload.runUser(isAsync)).toBe(true);
            expect(yield* workload.runForeground(isAsync)).toBe(true);
        }).pipe(Effect.provide(Workload.layer))
    );
});
