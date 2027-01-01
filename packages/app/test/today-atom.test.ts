import { setSystemTime, vi } from 'bun:test';

import { describe, expect, it } from '@effect/vitest';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as AtomRegistry from 'effect/reactivity/AtomRegistry';
import * as Stream from 'effect/Stream';
import * as TestClock from 'effect/testing/TestClock';

const appState = vi.hoisted(() => {
    const listeners = new Set<(state: string) => void>();

    return {
        currentState: 'active',
        emit: (state: string) => {
            listeners.forEach(listener => void listener(state));
        },
        addEventListener: (_event: string, listener: (state: string) => void) => {
            listeners.add(listener);

            return { remove: () => void listeners.delete(listener) };
        }
    };
});

vi.mock('react-native', () => ({ AppState: appState }));

import { todayAtom } from '../src/@generic/constant/today-atom.constant';
import { todayChanges } from '../src/@generic/constant/today-changes.constant';

const settle = Effect.repeat(Effect.yieldNow, { times: 50 });

const collectFrom = Effect.fnUntraced(function* (start: Date) {
    const seen: string[] = [];

    yield* TestClock.setTime(start.getTime());
    yield* Effect.forkChild(Stream.runForEach(todayChanges, date => Effect.sync(() => void seen.push(date.toISOString()))));
    yield* settle;

    return seen;
});

describe('todayChanges', () => {
    it.effect('emits at the UTC and the local midnight, and keeps going', () =>
        Effect.gen(function* () {
            const seen = yield* collectFrom(new Date(2026, 11, 31, 18, 0));

            expect(seen).toEqual(['2026-12-31T23:00:00.000Z']);

            yield* TestClock.adjust(Duration.hours(1));
            yield* settle;
            expect(seen.slice(1)).toEqual(['2027-01-01T00:00:00.000Z']);

            yield* TestClock.adjust(Duration.millis(Duration.toMillis(Duration.hours(5)) - 1));
            expect(seen).toHaveLength(2);

            yield* TestClock.adjust(1);
            yield* settle;
            expect(seen.slice(2)).toEqual(['2027-01-01T05:00:00.000Z']);

            yield* TestClock.adjust(Duration.days(1));
            yield* settle;
            expect(seen.slice(3)).toEqual(['2027-01-02T00:00:00.000Z', '2027-01-02T05:00:00.000Z']);
        })
    );

    it.effect.each([
        { day: 'the 23 hour spring day', start: new Date(2026, 2, 8), expected: '2026-03-09T04:00:00.000Z' },
        { day: 'the 25 hour autumn day', start: new Date(2026, 10, 1), expected: '2026-11-02T05:00:00.000Z' }
    ])('finds the local midnight after $day', ({ start, expected }) =>
        Effect.gen(function* () {
            const seen = yield* collectFrom(start);

            yield* TestClock.adjust(Duration.hours(25));
            yield* settle;

            expect(seen).toContain(expected);
        })
    );

    it.effect('reads the clock again when the app becomes active, and only then', () =>
        Effect.gen(function* () {
            const seen = yield* collectFrom(new Date(2026, 5, 15, 10, 0));

            yield* TestClock.adjust(Duration.hours(1));
            appState.emit('background');
            yield* settle;
            expect(seen).toHaveLength(1);

            appState.emit('active');
            yield* settle;
            expect(seen.slice(1)).toEqual(['2026-06-15T15:00:00.000Z']);
        })
    );
});

describe('todayAtom', () => {
    it.live('keeps one date object within a day and changes it on a resume on a later day', () =>
        Effect.gen(function* () {
            yield* Effect.acquireRelease(
                Effect.sync(() => void setSystemTime(new Date(2026, 11, 30, 10, 0))),
                () => Effect.sync(() => void setSystemTime())
            );

            const registry = AtomRegistry.make();
            yield* Effect.acquireRelease(
                Effect.sync(() => registry.mount(todayAtom)),
                unmount => Effect.sync(unmount)
            );
            const first = registry.get(todayAtom);
            yield* settle;

            setSystemTime(new Date(2026, 11, 30, 12, 0));
            appState.emit('active');
            yield* settle;
            expect(registry.get(todayAtom)).toBe(first);

            setSystemTime(new Date(2027, 0, 1, 9, 0));
            appState.emit('active');
            yield* settle;
            expect(registry.get(todayAtom).date).toEqual(new Date(2027, 0, 1, 9, 0));
        })
    );

    it.live.each([
        {
            direction: 'east',
            from: 'America/New_York',
            to: 'Europe/London',
            opened: '2027-01-01T04:30:00Z',
            resumed: '2027-01-01T04:45:00Z'
        },
        {
            direction: 'west',
            from: 'Europe/London',
            to: 'America/New_York',
            opened: '2027-01-01T00:30:00Z',
            resumed: '2027-01-01T15:00:00Z'
        }
    ])('changes the date when a move $direction shifts the local day', ({ from, to, opened, resumed }) =>
        Effect.gen(function* () {
            process.env.TZ = from;
            yield* Effect.acquireRelease(
                Effect.sync(() => void setSystemTime(new Date(opened))),
                () =>
                    Effect.sync(() => {
                        process.env.TZ = 'America/New_York';
                        setSystemTime();
                    })
            );

            const registry = AtomRegistry.make();
            yield* Effect.acquireRelease(
                Effect.sync(() => registry.mount(todayAtom)),
                unmount => Effect.sync(unmount)
            );
            yield* settle;
            const first = registry.get(todayAtom);

            process.env.TZ = to;
            setSystemTime(new Date(resumed));
            appState.emit('active');
            yield* settle;
            expect(registry.get(todayAtom)).not.toBe(first);
            expect(registry.get(todayAtom).date).toEqual(new Date(resumed));
        })
    );
});
