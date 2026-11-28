import * as Effect from 'effect/Effect';

import { seed } from '../seed/seed';

import { juneAt } from './june-at';
import { spend } from './spend';

export const seedCardSpending = (entries: readonly (readonly [title: string, day: number])[]) =>
    seed
        .account({ title: 'Card' })
        .pipe(
            Effect.tap(account => Effect.forEach(entries, ([title, day]) => spend(account.id, 10, title, juneAt(day)), { discard: true }))
        );
