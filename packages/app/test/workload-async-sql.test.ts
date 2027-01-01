import * as SqliteClient from '@effect/sql-sqlite-react-native/SqliteClient';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as Layer from 'effect/Layer';

import { Workload } from '../src/@generic/service/workload.service';

import { inertDbLayer } from './fixture/inert-db-layer';

describe('Workload', () => {
    it.effect('runs the SQL of user and foreground work off the JavaScript thread', () =>
        Effect.gen(function* () {
            const workload = yield* Workload;
            const isAsync = Effect.service(SqliteClient.AsyncQuery);

            expect(yield* isAsync).toBe(false);
            expect(yield* workload.runUser(isAsync)).toBe(true);
            expect(yield* workload.runForeground(isAsync)).toBe(true);
        }).pipe(Effect.provide(Layer.provide(Workload.layer, [inertDbLayer, FetchHttpClient.layer])))
    );
});
