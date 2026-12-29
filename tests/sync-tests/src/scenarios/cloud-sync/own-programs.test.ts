import { expect, it } from '@effect/vitest';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';

import { isPositiveNumber, isString } from '@rnw-community/shared';

import { runOwnProgram } from '../../harness/cloud/own-program';

const first = Number(process.env['OWN_FIRST'] ?? 1);
const count = Number(process.env['OWN_PROGRAMS'] ?? 6);
const isTraced = process.env['OWN_TRACE'] === '1';

const describeValue = (value: unknown) => (isString(value) ? value : JSON.stringify(value));

it.effect(
    'random days of a family leave the same books on every phone',
    () =>
        Effect.gen(function* () {
            expect(Number.isSafeInteger(first)).toBe(true);
            expect(Number.isSafeInteger(count)).toBe(true);
            expect(count).toBeGreaterThan(0);

            const failed = new Map<string, number[]>();
            const trace: string[] = [];

            for (let seed = first; seed < first + count; seed += 1) {
                const problems = yield* Effect.scoped(
                    runOwnProgram(seed, seed % 2 === 1, (...what) => {
                        if (isTraced) {
                            trace.push(what.map(describeValue).join(' '));
                        }
                    })
                ).pipe(Effect.catchCause(cause => Effect.succeed([`crash: ${Cause.pretty(cause).slice(0, isTraced ? 3000 : 200)}`])));

                problems.forEach(problem => failed.set(problem, [...(failed.get(problem) ?? []), seed]));
            }

            expect({ ...Object.fromEntries(failed), ...(isTraced && isPositiveNumber(failed.size) && { trace }) }).toEqual({});
        }),
    { timeout: 600_000 }
);
