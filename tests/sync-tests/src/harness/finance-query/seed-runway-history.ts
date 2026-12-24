import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';

import { subtractMonths } from '../scenario/subtract-months';

import { earn } from './earn';
import { spend } from './spend';

export const seedRunwayHistory = Effect.fnUntraced(function* (accountId: number) {
    const now = yield* DateTime.nowAsDate;

    yield* Effect.forEach(
        [1, 2, 3, 4],
        monthsAgo =>
            Effect.all([
                earn(accountId, 3000, 'ACME SALARY', subtractMonths(new Date(now.getFullYear(), now.getMonth(), 10, 12), monthsAgo)),
                spend(accountId, 2000, 'Rent', subtractMonths(new Date(now.getFullYear(), now.getMonth(), 12, 12), monthsAgo))
            ]),
        { discard: true }
    );
});
