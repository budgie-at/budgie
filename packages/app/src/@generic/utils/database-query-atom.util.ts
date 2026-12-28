import { getTableName } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Atom from 'effect/reactivity/Atom';

import { appAtomRuntime } from '../runtime/app.runtime';

import type { AppServices } from '../runtime/app.runtime';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';

export const databaseQueryAtom = <A, E, R extends AppServices = AppServices, ER = never>(
    tables: readonly SQLiteTable[],
    effect: Effect.Effect<A, E, NoInfer<R>> | ((get: Atom.AtomContext) => Effect.Effect<A, E, NoInfer<R>>),
    runtime?: Atom.AtomRuntime<R, ER>
) => {
    const resolvedRuntime = runtime ?? appAtomRuntime;

    return resolvedRuntime.factory
        .withReactivity(tables.map(table => getTableName(table)))(
            resolvedRuntime.atom(get => (Effect.isEffect(effect) ? effect : effect(get)))
        )
        .pipe(Atom.setIdleTTL(30_000));
};
