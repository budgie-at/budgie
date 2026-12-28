import { buildTestDb, makeTestPlatformLayer, resetTestDb } from '@budgie-at/test-kit';
import { Db, SettingsRepository } from '@budgie/contracts';
import { beforeEach, describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Latch from 'effect/Latch';
import * as Layer from 'effect/Layer';

import { RecurringDetectorVersion, RecurringRefreshService } from '../src/index';
import { RecurringDetectionCheckRepository } from '../src/repository/recurring-detection-check.repository';
import { RecurringRepository } from '../src/repository/recurring.repository';

import { NOW, seedCharges, seedMonthlyCharges, testDb } from './test-context';

const HOUR_MS = 3_600_000;
const LATER = new Date(NOW.getTime() + HOUR_MS);
const WINDOW_EDGE = new Date(2023, 5, 15, 13, 30);

const makeLauncher = (beforeCharges: Effect.Effect<void> = Effect.void) => {
    let detections = 0;
    const countedRepositoryLayer = Layer.effect(
        RecurringRepository,
        Effect.map(RecurringRepository.make, repository => ({
            ...repository,
            findCharges: (...args: Parameters<typeof repository.findCharges>) =>
                beforeCharges.pipe(Effect.andThen(repository.findCharges(...args))),
            findEverLinkedSeriesIds: Effect.suspend(() => {
                detections += 1;

                return repository.findEverLinkedSeriesIds;
            })
        }))
    );
    const refreshLayer = Layer.effect(RecurringRefreshService, RecurringRefreshService.make).pipe(
        Layer.provide([countedRepositoryLayer, RecurringDetectionCheckRepository.layer, SettingsRepository.layer])
    );

    return Effect.fnUntraced(function* (now: Date = LATER) {
        const before = detections;
        yield* Effect.flatMap(RecurringRefreshService, service => service.refresh(now)).pipe(Effect.provide(Layer.fresh(refreshLayer)));

        return detections - before;
    });
};

const launch = makeLauncher();

const setTimeZone = (timeZone: string) => {
    process.env['TZ'] = timeZone;
};

const execute = (sql: string) => Db.query(db => db.$client.unsafe(sql));

const seedSettled = Effect.gen(function* () {
    const seed = yield* seedCharges();
    yield* seedMonthlyCharges(seed, 'NETFLIX', [6, 5, 4, 3, 2, 1], 5, 12);
    yield* seedMonthlyCharges(seed, 'BAKERY', [2], 9, 4);
    yield* execute(`INSERT INTO categories (id, title, icon) VALUES (9001, 'Shows', 'Home')`);
    yield* execute(
        `INSERT INTO accounts (id, instrument_id, title, type, nature) SELECT 9001, instrument_id, 'Second', type, nature FROM accounts LIMIT 1`
    );
    yield* execute(
        `INSERT INTO accounts (id, instrument_id, title, type, nature, is_active) SELECT 9002, instrument_id, 'Closed', type, nature, 0 FROM accounts LIMIT 1`
    );
    yield* execute(
        `INSERT INTO budgets (id, name, period, period_start_day, use_last_day_of_month, overall_limit, other_limit, instrument_id)
            VALUES (9001, 'Main', 'MONTHLY', 1, 0, 0, 0, 1)`
    );
    yield* seed('ARCHIVED', 3, 7, 6);
    yield* execute(
        `UPDATE transaction_entries SET account_id = 9002 WHERE transaction_id = (SELECT id FROM transactions WHERE title = 'ARCHIVED')`
    );
    yield* launch(NOW);
    yield* seed('OLD', 0, 1, 12);
    yield* execute(`UPDATE transactions SET operated_at = ${WINDOW_EDGE.getTime() / 1000} WHERE title = 'OLD'`);
    yield* seed('ANCIENT', 40, 1, 12);
    yield* execute(
        `INSERT INTO recurring_series_transaction (series_id, transaction_id, cycle_date, matched_by)
            SELECT (SELECT MIN(id) FROM recurring_series), id, operated_at, 'USER' FROM transactions WHERE title IN ('OLD', 'ANCIENT')`
    );
    yield* launch();
    yield* launch();
    expect(yield* launch()).toBe(0);
});

const LAST_CHARGE = `(SELECT id FROM transactions WHERE title = 'NETFLIX' ORDER BY operated_at DESC LIMIT 1)`;
const updateCharge = (set: string) => `UPDATE transactions SET ${set} WHERE id = ${LAST_CHARGE}`;
const updateEntry = (set: string) => `UPDATE transaction_entries SET ${set} WHERE transaction_id = ${LAST_CHARGE}`;
const updateLink = (set: string) => `UPDATE recurring_series_transaction SET ${set} WHERE transaction_id = ${LAST_CHARGE}`;

const INPUT_CHANGES = [
    ['transaction title', updateCharge(`title = 'HULU'`)],
    ['transaction comment', updateCharge(`comment = 'yearly plan'`)],
    ['transaction date', updateCharge('operated_at = operated_at + 86400')],
    ['transaction type', updateCharge(`type = 'TRANSFER'`)],
    ['transaction deletion', updateCharge('deleted_at = 1')],
    ['transaction consolidation parent', updateCharge(`consolidation_parent_transaction_id = (SELECT MIN(id) FROM transactions)`)],
    ['charge on an inactive account', `UPDATE transactions SET title = 'RENAMED' WHERE title = 'ARCHIVED'`],
    ['linked charge older than the history window', `UPDATE transactions SET operated_at = operated_at - 86400 WHERE title = 'ANCIENT'`],
    ['entry amount', updateEntry('amount = amount + 1')],
    ['entry IBAN', updateEntry(`to_iban = 'AT611904300234573201'`)],
    ['entry category', updateEntry('category_id = 9001')],
    ['entry account', updateEntry('account_id = 9001')],
    ['entry type', updateEntry(`type = 'DEBIT'`)],
    ['entry deletion', updateEntry('deleted_at = 1')],
    ['account currency', 'UPDATE accounts SET instrument_id = 2'],
    ['account activity', 'UPDATE accounts SET is_active = 0'],
    ['account type', `UPDATE accounts SET type = 'DEBT'`],
    ['default currency', 'UPDATE settings SET default_instrument_id = 2'],
    ['exchange rate', `UPDATE exchange_rates SET rate = rate * 2`, 'UPDATE settings SET default_instrument_id = 2'],
    ['series user state', `UPDATE recurring_series SET user_state = 'DISMISSED'`],
    ['series schedule', 'UPDATE recurring_series SET cadence_interval = 2'],
    ['series reminder', 'UPDATE recurring_series SET reminder_days_before = 3'],
    ['series deletion', 'UPDATE recurring_series SET deleted_at = 1'],
    ['link exclusion', updateLink('is_excluded = 1')],
    ['link cycle date', updateLink('cycle_date = cycle_date + 86400')],
    ['link owner', updateLink(`matched_by = 'USER'`)],
    ['link deletion', updateLink('deleted_at = 1')],
    ['removed link row', `DELETE FROM recurring_series_transaction WHERE transaction_id = ${LAST_CHARGE}`],
    [
        'sinking fund',
        `INSERT INTO budget_sinking_funds (budget_id, name, category_id, target_amount, due_at, recurring_series_id)
            SELECT 9001, 'Fund', 9001, 1, 1, id FROM recurring_series LIMIT 1`
    ]
] as const;

beforeEach(() => Effect.runPromise(resetTestDb(testDb)));

describe('recurring detection on relaunch', () => {
    it.effect('skips when nothing it reads has changed', () =>
        Effect.gen(function* () {
            yield* seedSettled;
            yield* execute(`UPDATE transactions SET needs_embedding = 1, updated_at = updated_at + 5`);

            expect(yield* launch()).toBe(0);
        }).pipe(Effect.provide(makeTestPlatformLayer(testDb)))
    );

    it.effect.each(INPUT_CHANGES)('runs after a change of %s', ([, change, setup]) =>
        Effect.gen(function* () {
            yield* execute(
                `INSERT INTO exchange_rates (base_instrument_id, quote_instrument_id, rate) VALUES (1, 2, 3) ON CONFLICT DO UPDATE SET rate = 3`
            );
            yield* execute(setup ?? 'SELECT 1');
            yield* seedSettled;
            yield* execute(change);

            expect(yield* launch()).toBe(1);
        }).pipe(Effect.provide(makeTestPlatformLayer(testDb)))
    );

    it.effect('runs on another day, in another time zone and after an update', () =>
        Effect.gen(function* () {
            yield* seedSettled;

            expect(yield* launch().pipe(Effect.provideService(RecurringDetectorVersion, '9.9.9'))).toBe(1);
            expect(yield* launch()).toBe(1);
            expect(yield* launch(new Date(LATER.getTime() + 24 * HOUR_MS))).toBe(1);
            expect(yield* launch()).toBe(1);
            const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
            setTimeZone('Europe/Berlin');
            expect(yield* launch().pipe(Effect.ensuring(Effect.sync(() => void setTimeZone(timeZone))))).toBe(1);
        }).pipe(Effect.provide(makeTestPlatformLayer(testDb)))
    );

    it.effect('runs later the same day after a check at exactly midnight', () =>
        Effect.gen(function* () {
            yield* seedSettled;
            const midnight = new Date(2026, 5, 16);
            yield* launch(midnight);

            expect(yield* launch(midnight)).toBe(0);
            expect(yield* launch(new Date(midnight.getTime() + HOUR_MS))).toBe(1);
        }).pipe(Effect.provide(makeTestPlatformLayer(testDb)))
    );

    it.effect('runs again when a day that began at 01:00 a year ago leaves the stored history', () =>
        Effect.gen(function* () {
            const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
            setTimeZone('Africa/Cairo');
            yield* Effect.gen(function* () {
                yield* seedSettled;
                const lastStoredMoment = new Date(2026, 3, 25, 1);
                yield* launch(lastStoredMoment);

                expect(yield* launch(lastStoredMoment)).toBe(0);
                expect(yield* launch(new Date(lastStoredMoment.getTime() + 60_000))).toBe(1);
            }).pipe(Effect.ensuring(Effect.sync(() => void setTimeZone(timeZone))));
        }).pipe(Effect.provide(makeTestPlatformLayer(testDb)))
    );

    it.effect('still detects when the check cannot be saved', () =>
        Effect.gen(function* () {
            yield* seedSettled;
            const blockWrites = execute('PRAGMA query_only = ON').pipe(Effect.provideService(Db, testDb), Effect.orDie, Effect.asVoid);
            const launchBlocked = makeLauncher(blockWrites)().pipe(Effect.provideService(RecurringDetectorVersion, '9.9.9'));

            expect(yield* launchBlocked.pipe(Effect.ensuring(Effect.ignore(execute('PRAGMA query_only = OFF'))))).toBe(1);
            expect(yield* launch()).toBe(0);
        }).pipe(Effect.provide(makeTestPlatformLayer(testDb)))
    );

    it.effect('runs again when the rows return to the state before a detection that wrote', () =>
        Effect.gen(function* () {
            const seed = yield* seedCharges();
            yield* seedMonthlyCharges(seed, 'NETFLIX', [6, 5, 4, 3, 2, 1], 5, 12);
            yield* launch();
            yield* execute('DELETE FROM recurring_series_transaction');
            yield* execute('DELETE FROM recurring_series');

            expect(yield* launch()).toBe(1);
        }).pipe(Effect.provide(makeTestPlatformLayer(testDb)))
    );

    it.effect('runs when a linked charge leaves the history window during the day', () =>
        Effect.gen(function* () {
            yield* seedSettled;

            expect(yield* launch(new Date(LATER.getTime() + HOUR_MS))).toBe(1);
        }).pipe(Effect.provide(makeTestPlatformLayer(testDb)))
    );

    it.effect('runs again after a failed or interrupted detection', () =>
        Effect.gen(function* () {
            yield* seedSettled;
            yield* execute(updateEntry('amount = amount + 1'));
            yield* Effect.exit(makeLauncher(Effect.die('failed'))());
            expect(yield* launch()).toBe(1);

            yield* execute(updateEntry('amount = amount + 1'));
            const started = yield* Latch.make();
            const fiber = yield* Effect.forkChild(makeLauncher(started.open.pipe(Effect.andThen(Effect.never)))());
            yield* started.await;
            yield* Fiber.interrupt(fiber);
            expect(yield* launch()).toBe(1);
        }).pipe(Effect.provide(makeTestPlatformLayer(testDb)))
    );

    it.effect('runs on a database that replaced the checked one', () =>
        Effect.gen(function* () {
            yield* seedSettled;
            const restored = yield* Effect.promise(() => buildTestDb());

            expect(yield* launch().pipe(Effect.provideService(Db, restored))).toBe(1);
        }).pipe(Effect.provide(makeTestPlatformLayer(testDb)))
    );
});
