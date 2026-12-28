import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { buildTestDb, makeTestDatabase, makeTestPlatformLayer, resetTestDb } from '@budgie-at/test-kit';
import { Db, SettingsRepository } from '@budgie/contracts';
import { beforeEach, describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';
import * as Latch from 'effect/Latch';
import * as Layer from 'effect/Layer';
import * as TestClock from 'effect/testing/TestClock';

import { RecurringDetectionCheckStore, RecurringDetectorVersion, RecurringRefreshService } from '../src/index';
import { RecurringDetectionCheckRepository } from '../src/repository/recurring-detection-check.repository';
import { RecurringRepository } from '../src/repository/recurring.repository';

import { NOW, seedCharges, seedMonthlyCharges, testDb } from './test-context';

const HOUR_MS = 3_600_000;
const LATER = new Date(NOW.getTime() + HOUR_MS);
const WINDOW_EDGE = new Date(2023, 5, 15, 13, 30);

const platformLayer = Layer.merge(
    makeTestPlatformLayer(testDb),
    Layer.sync(RecurringDetectionCheckStore, () => {
        let savedCheck: string | null = null;

        return {
            read: Effect.sync(() => savedCheck),
            save: (check: string) =>
                Effect.sync(() => {
                    savedCheck = check;
                })
        };
    })
);

const makeLauncher = (beforeCharges: Effect.Effect<void> = Effect.void, afterCreate: Effect.Effect<void> = Effect.void) => {
    let detections = 0;
    const countedRepositoryLayer = Layer.effect(
        RecurringRepository,
        Effect.map(RecurringRepository.make, repository => ({
            ...repository,
            findCharges: (...args: Parameters<typeof repository.findCharges>) =>
                beforeCharges.pipe(Effect.andThen(repository.findCharges(...args))),
            createSeries: (...args: Parameters<typeof repository.createSeries>) =>
                repository.createSeries(...args).pipe(Effect.tap(() => afterCreate)),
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

const copyToFile = Effect.gen(function* () {
    const directory = yield* Effect.acquireRelease(
        Effect.sync(() => mkdtempSync(join(tmpdir(), 'recurring-check-'))),
        path => Effect.sync(() => void rmSync(path, { recursive: true }))
    );
    const source = join(directory, 'source.sqlite');
    yield* execute(`VACUUM INTO '${source}'`);
    const fileDb = yield* Effect.promise(() => buildTestDb(source));
    const [{ file }] = yield* fileDb.$client.unsafe<{ readonly file: string }>('PRAGMA database_list');

    return {
        fileDb,
        openReader: Effect.acquireRelease(
            Effect.sync(() => new DatabaseSync(file, { readOnly: true })),
            database => Effect.sync(() => void database.close())
        )
    };
});

const useTimeZone = Effect.fnUntraced(function* (zone: string) {
    const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
    yield* Effect.acquireRelease(
        Effect.sync(() => void setTimeZone(zone)),
        () => Effect.sync(() => void setTimeZone(timeZone))
    );
});

const liveRows = execute(`SELECT
    (SELECT COUNT(*) FROM recurring_series WHERE deleted_at IS NULL) AS series,
    (SELECT COUNT(*) FROM recurring_series_transaction WHERE deleted_at IS NULL) AS links`);

const seedAnnualCharges = Effect.flatMap(seedCharges(), seed => seedMonthlyCharges(seed, 'INSURANCE CO', [39, 27, 15], 30, 120));

const forceAnnualDetection = Effect.fnUntraced(function* (now: Date) {
    const { fileDb } = yield* copyToFile;

    return yield* launch(now).pipe(
        Effect.provideService(RecurringDetectionCheckStore, { read: Effect.succeed(null), save: () => Effect.void }),
        Effect.andThen(liveRows),
        Effect.provideService(Db, fileDb)
    );
});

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
    ['account currency', 'UPDATE accounts SET instrument_id = 2', 'UPDATE exchange_rates SET rate = 1'],
    ['account activity', 'UPDATE accounts SET is_active = 0'],
    ['account type', `UPDATE accounts SET type = 'DEBT'`],
    ['default currency', 'UPDATE settings SET default_instrument_id = 2', 'UPDATE exchange_rates SET rate = 1'],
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
        }).pipe(Effect.provide(platformLayer))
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
        }).pipe(Effect.provide(platformLayer))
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
        }).pipe(Effect.provide(platformLayer))
    );

    it.effect('runs after an expense became an income', () =>
        Effect.gen(function* () {
            yield* seedSettled;
            yield* execute(updateCharge(`type = 'INCOME'`));
            yield* execute(updateEntry(`type = 'DEBIT'`));

            expect(yield* launch()).toBe(1);
        }).pipe(Effect.provide(platformLayer))
    );

    it.effect('runs the next day even when no charge leaves the history window', () =>
        Effect.gen(function* () {
            yield* seedMonthlyCharges(yield* seedCharges(), 'NETFLIX', [6, 5, 4, 3, 2, 1], 5, 12);
            yield* launch(NOW);
            yield* launch(NOW);

            expect(yield* launch(NOW)).toBe(0);
            expect(yield* launch(new Date(NOW.getTime() + 24 * HOUR_MS))).toBe(1);
        }).pipe(Effect.provide(platformLayer))
    );

    it.effect('runs later the same day after a check at exactly midnight', () =>
        Effect.gen(function* () {
            yield* seedSettled;
            const midnight = new Date(2026, 5, 16);
            yield* launch(midnight);

            expect(yield* launch(midnight)).toBe(0);
            expect(yield* launch(new Date(midnight.getTime() + HOUR_MS))).toBe(1);
        }).pipe(Effect.provide(platformLayer))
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
        }).pipe(Effect.provide(platformLayer))
    );

    it.effect.each([
        ['Europe/Vienna', 30, 0, 0, 1],
        ['America/Nuuk', 29, 22, 30, 60]
    ] as const)('expires the annual suggestion when the stored history advances in %s', ([zone, day, hour, minute, elapsedMinutes]) =>
        Effect.gen(function* () {
            yield* useTimeZone(zone);
            const early = new Date(2026, 2, day, hour, minute);
            const late = new Date(early.getTime() + elapsedMinutes * 60_000);
            yield* seedAnnualCharges;
            yield* launch(early);
            yield* launch(early);
            expect(yield* launch(early)).toBe(0);
            expect(yield* liveRows).toEqual([{ series: 1, links: 3 }]);

            const forced = yield* forceAnnualDetection(late);
            expect(forced).toEqual([{ series: 0, links: 0 }]);
            expect(yield* launch(late)).toBe(1);
            expect(yield* liveRows).toEqual(forced);
            yield* launch(late);
            expect(yield* launch(late)).toBe(0);
        }).pipe(Effect.scoped, Effect.provide(platformLayer))
    );

    it.effect.each([
        ['after the refresh', false],
        ['during the second pause', true]
    ] as const)('rejects detection in a different time zone even when the zone returns %s', ([, returnDuringPause]) =>
        Effect.gen(function* () {
            yield* useTimeZone('America/Nuuk');
            const early = new Date(2026, 2, 29, 22, 30);
            yield* seedAnnualCharges;
            yield* execute('UPDATE transactions SET comment = hex(zeroblob(70000)) WHERE id = (SELECT MIN(id) FROM transactions)');
            const refresh = yield* Effect.forkChild(launch(early));
            yield* TestClock.adjust(0);
            setTimeZone('Europe/Vienna');
            yield* TestClock.adjust(1);
            if (returnDuringPause) {
                setTimeZone('America/Nuuk');
            }
            yield* TestClock.adjust(1);
            expect(yield* Fiber.join(refresh)).toBe(1);
            expect(yield* liveRows).toEqual([{ series: 0, links: 0 }]);
            setTimeZone('America/Nuuk');
            const later = new Date(early.getTime() + 60_000);
            const forced = yield* TestClock.withLive(forceAnnualDetection(later));
            expect(forced).toEqual([{ series: 1, links: 3 }]);
            expect(yield* TestClock.withLive(launch(later))).toBe(1);
            expect(yield* liveRows).toEqual(forced);
            expect(yield* Effect.flatMap(RecurringDetectionCheckStore, store => store.read)).toBeNull();
        }).pipe(Effect.scoped, Effect.provide(platformLayer))
    );

    it.effect('still detects when the check storage is unavailable', () =>
        Effect.gen(function* () {
            const unavailable = Effect.die('unavailable');
            yield* seedSettled;
            const { read } = yield* RecurringDetectionCheckStore;
            yield* execute(updateCharge(`comment = 'yearly plan'`));

            const launchWith = (store: typeof RecurringDetectionCheckStore.Service) =>
                launch().pipe(Effect.provideService(RecurringDetectionCheckStore, store));
            expect(yield* launchWith({ read: unavailable, save: () => Effect.void })).toBe(1);
            expect(yield* launchWith({ read, save: () => unavailable })).toBe(1);
            expect(yield* launch()).toBe(1);
            expect(yield* launch()).toBe(0);
        }).pipe(Effect.provide(platformLayer))
    );

    it.effect.each([
        ['reading', true],
        ['saving', false]
    ] as const)('stops when interrupted while %s the check', ([, isReading]) =>
        Effect.gen(function* () {
            yield* seedSettled;
            yield* execute(updateCharge(`comment = 'yearly plan'`));
            const started = yield* Latch.make();
            const stall = started.open.pipe(Effect.andThen(Effect.never));
            const store = { read: isReading ? stall : Effect.succeed(null), save: () => stall };
            const fiber = yield* Effect.forkChild(launch().pipe(Effect.provideService(RecurringDetectionCheckStore, store)));
            yield* started.await;
            yield* Fiber.interrupt(fiber);

            expect(Exit.hasInterrupts(yield* Fiber.await(fiber))).toBe(true);
            expect(yield* launch()).toBe(1);
        }).pipe(Effect.provide(platformLayer))
    );

    it.effect.each([
        ['read', Effect.never, Effect.void],
        ['save', Effect.succeed(null), Effect.never],
        ['read and save', Effect.never, Effect.never]
    ] as const)('finishes the refresh and frees later work when the check %s never settles', ([, read, save]) =>
        Effect.gen(function* () {
            yield* seedSettled;
            yield* execute(updateCharge(`comment = 'yearly plan'`));
            const finished: string[] = [];
            const finish = (name: string) => Effect.sync(() => void finished.push(name));
            const work = yield* Effect.gen(function* () {
                const service = yield* RecurringRefreshService;
                const refresh = yield* Effect.forkChild(service.refresh(LATER).pipe(Effect.andThen(finish('reminder'))));
                yield* Effect.yieldNow;
                const match = yield* Effect.forkChild(service.matchRecent(LATER).pipe(Effect.andThen(finish('match'))));
                const initial = yield* Effect.forkChild(service.ensureInitial(LATER).pipe(Effect.andThen(finish('initial'))));
                yield* TestClock.adjust('5 seconds');

                return yield* Effect.all([Fiber.join(refresh), Fiber.join(match), Fiber.join(initial)]);
            }).pipe(
                Effect.provide(Layer.fresh(RecurringRefreshService.layer)),
                Effect.provideService(RecurringDetectionCheckStore, { read, save: () => save })
            );

            expect(work).toHaveLength(3);
            expect(finished.toSorted()).toEqual(['initial', 'match', 'reminder']);
        }).pipe(Effect.provide(platformLayer))
    );

    it.effect.each([
        ['fails', Effect.die('failed')],
        ['is interrupted', Effect.interrupt]
    ] as const)('keeps no partial series when reading the inputs ends the transaction and the detection %s', ([, stop]) =>
        Effect.gen(function* () {
            const seed = yield* seedCharges();
            yield* seedMonthlyCharges(seed, 'NETFLIX', [6, 5, 4, 3, 2, 1], 5, 12);
            yield* seedMonthlyCharges(seed, 'SPOTIFY', [6, 5, 4, 3, 2, 1], 9, 7);
            const { $client } = testDb;
            const abortingClient = new Proxy($client, {
                get: (target, property, receiver): unknown =>
                    property === 'unsafe'
                        ? (query: string, params?: readonly unknown[]) =>
                              target.unsafe(
                                  query.includes('octet_length') ? 'ROLLBACK' : query,
                                  query.includes('octet_length') ? [] : params
                              )
                        : Reflect.get(target, property, receiver)
            });
            const abortingDb = yield* makeTestDatabase(abortingClient);
            const findSeriesIds = execute('SELECT id FROM recurring_series');

            const failed = yield* Effect.exit(makeLauncher(Effect.void, stop)().pipe(Effect.provideService(Db, abortingDb)));
            expect(Exit.isFailure(failed)).toBe(true);
            expect(yield* findSeriesIds).toEqual([]);

            expect(yield* launch().pipe(Effect.provideService(Db, abortingDb))).toBe(1);
            expect(yield* findSeriesIds).toHaveLength(2);
            expect(yield* Effect.flatMap(RecurringDetectionCheckStore, store => store.read)).toBeNull();
            yield* launch();
            expect(yield* launch()).toBe(0);
        }).pipe(Effect.provide(platformLayer))
    );

    it.effect('saves no check when a charge changes between the check and the detection', () =>
        Effect.gen(function* () {
            yield* seedSettled;
            const { read } = yield* RecurringDetectionCheckStore;
            const checkBefore = yield* read;
            yield* execute(updateCharge(`comment = 'yearly plan'`));
            const change = execute(updateCharge(`comment = comment || '!'`)).pipe(Effect.provideService(Db, testDb), Effect.orDie);

            expect(yield* launch().pipe(Effect.provideService(Db.TransactionBoundary, effect => Effect.andThen(change, effect)))).toBe(1);
            expect(yield* read).toBe(checkBefore);
            expect(yield* launch()).toBe(1);
        }).pipe(Effect.provide(platformLayer))
    );

    it.effect('checks a large same-length edit and reuses the result on the next launch', () =>
        Effect.gen(function* () {
            yield* seedSettled;
            for (const prefix of ['A', 'B']) {
                yield* execute(updateCharge(`comment = '${prefix}' || hex(zeroblob(70000))`));
                const started = yield* Latch.make();
                const { read } = yield* RecurringDetectionCheckStore;
                const previous = yield* read;
                const refresh = yield* Effect.forkChild(makeLauncher(Effect.asVoid(started.open))());
                yield* TestClock.adjust(0);
                expect(started.isOpen()).toBe(false);
                yield* TestClock.adjust(1);
                expect(started.isOpen()).toBe(true);
                expect(yield* read).toBe(previous);
                yield* TestClock.adjust(1);
                expect(yield* Fiber.join(refresh)).toBe(1);
                expect(yield* read).not.toBe(previous);
                expect(yield* launch()).toBe(0);
            }
        }).pipe(Effect.provide(platformLayer))
    );

    it.effect('always runs inside a transaction of the caller', () =>
        Effect.gen(function* () {
            yield* seedSettled;

            expect(yield* Db.transaction(launch())).toBe(1);
            expect(yield* launch()).toBe(0);
        }).pipe(Effect.provide(platformLayer))
    );

    it.effect('writes nothing to the database to save the check', () =>
        Effect.gen(function* () {
            yield* seedSettled;
            yield* execute(updateCharge(`comment = 'yearly plan'`));
            const { fileDb, openReader } = yield* copyToFile;
            const reader = yield* openReader;
            const readDataVersion = Effect.sync(() => reader.prepare('PRAGMA data_version').get());
            const versionBefore = yield* readDataVersion;

            expect(yield* launch().pipe(Effect.provideService(Db, fileDb))).toBe(1);
            expect(yield* launch().pipe(Effect.provideService(Db, fileDb))).toBe(0);
            expect(yield* readDataVersion).toEqual(versionBefore);
        }).pipe(Effect.scoped, Effect.provide(platformLayer))
    );

    it.effect('fails and saves no check when the commit of a detection fails', () =>
        Effect.gen(function* () {
            yield* seedMonthlyCharges(yield* seedCharges(), 'NETFLIX', [6, 5, 4, 3, 2, 1], 5, 12);
            const { fileDb, openReader } = yield* copyToFile;
            const findSeriesIds = execute('SELECT id FROM recurring_series');

            yield* Effect.gen(function* () {
                yield* execute('PRAGMA journal_mode = DELETE');
                yield* execute('PRAGMA busy_timeout = 0');
                const reader = yield* openReader;
                reader.exec('BEGIN');
                reader.prepare('SELECT COUNT(*) FROM transactions').get();
                expect(Exit.isFailure(yield* Effect.exit(launch()))).toBe(true);
                reader.exec('COMMIT');
                const { read } = yield* RecurringDetectionCheckStore;
                expect(yield* read).toBeNull();
                expect(yield* findSeriesIds).toEqual([]);

                expect(yield* launch()).toBe(1);
                expect(yield* findSeriesIds).toHaveLength(1);
            }).pipe(Effect.provideService(Db, fileDb));
        }).pipe(Effect.scoped, Effect.provide(platformLayer))
    );

    it.effect('finds the series after a rename that gave the former checksum the same value', () =>
        Effect.gen(function* () {
            const seed = yield* seedCharges();
            yield* seed('A FITNESS STORE D', 3, 5, 12);
            yield* seed('B FITNESS STORE B', 2, 5, 12);
            yield* seed('B FITNESS STORE B', 1, 5, 12);
            yield* launch(NOW);
            expect(yield* launch(NOW)).toBe(0);
            yield* execute(`UPDATE transactions SET title = 'B FITNESS STORE B'`);

            expect(yield* launch(NOW)).toBe(1);
            expect(yield* execute('SELECT status FROM recurring_series')).toEqual([{ status: 'ACTIVE' }]);
            expect(yield* execute('SELECT id FROM recurring_series_transaction')).toHaveLength(3);
        }).pipe(Effect.provide(platformLayer))
    );

    it.effect.each([
        ['many long comments', `UPDATE transactions SET comment = hex(zeroblob(300000))`],
        ['one comment that grows when escaped', updateCharge(`comment = replace(hex(zeroblob(400000)), '0', char(1))`)]
    ] as const)('always runs while its inputs are too large to check: %s', ([, change]) =>
        Effect.gen(function* () {
            yield* seedSettled;
            yield* execute(change);
            yield* launch();
            yield* launch();

            expect(yield* launch()).toBe(1);
            yield* execute(`UPDATE transactions SET comment = ''`);
            yield* launch();
            yield* launch();
            expect(yield* launch()).toBe(0);
        }).pipe(Effect.provide(platformLayer))
    );

    it.effect('runs again when the rows return to the state before a detection that wrote', () =>
        Effect.gen(function* () {
            const seed = yield* seedCharges();
            yield* seedMonthlyCharges(seed, 'NETFLIX', [6, 5, 4, 3, 2, 1], 5, 12);
            yield* launch();
            yield* execute('DELETE FROM recurring_series_transaction');
            yield* execute('DELETE FROM recurring_series');

            expect(yield* launch()).toBe(1);
        }).pipe(Effect.provide(platformLayer))
    );

    it.effect('runs when a linked charge leaves the history window during the day', () =>
        Effect.gen(function* () {
            yield* seedSettled;

            expect(yield* launch(new Date(LATER.getTime() + HOUR_MS))).toBe(1);
        }).pipe(Effect.provide(platformLayer))
    );

    it.effect('runs again after a failed or interrupted detection', () =>
        Effect.gen(function* () {
            yield* seedSettled;
            yield* execute(updateEntry('amount = amount + 1'));
            expect(Exit.isFailure(yield* Effect.exit(makeLauncher(Effect.die('failed'))()))).toBe(true);
            expect(yield* launch()).toBe(1);

            yield* execute(updateEntry('amount = amount + 1'));
            const started = yield* Latch.make();
            const fiber = yield* Effect.forkChild(makeLauncher(started.open.pipe(Effect.andThen(Effect.never)))());
            yield* started.await;
            yield* Fiber.interrupt(fiber);
            expect(yield* launch()).toBe(1);
        }).pipe(Effect.provide(platformLayer))
    );

    it.effect('runs on a database that replaced the checked one', () =>
        Effect.gen(function* () {
            yield* seedSettled;
            const restored = yield* Effect.promise(() => buildTestDb());

            expect(yield* launch().pipe(Effect.provideService(Db, restored))).toBe(1);
        }).pipe(Effect.provide(platformLayer))
    );
});
