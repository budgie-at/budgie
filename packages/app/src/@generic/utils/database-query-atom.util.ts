import { getTableName } from 'drizzle-orm';
import * as Atom from 'effect/reactivity/Atom';

import { appAtomRuntime } from '../runtime/app.runtime';

import type { AppServices } from '../runtime/app.runtime';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import type * as Effect from 'effect/Effect';

export const databaseQueryAtom = <A, E, R extends AppServices = AppServices, ER = never>(
    tables: readonly SQLiteTable[],
    effect: Effect.Effect<A, E, NoInfer<R>>,
    runtime?: Atom.AtomRuntime<R, ER>
) => {
    const resolvedRuntime = runtime ?? appAtomRuntime;

    return resolvedRuntime.factory
        .withReactivity(tables.map(table => getTableName(table)))(resolvedRuntime.atom(effect))
        .pipe(Atom.setIdleTTL(30_000));
};
