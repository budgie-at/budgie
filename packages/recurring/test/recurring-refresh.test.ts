import { resetTestDb } from '@budgie-at/test-kit';
import {
    BudgetEntityTable,
    BudgetPeriodEnum,
    BudgetSinkingFundEntityTable,
    Db,
    LanguageEnum,
    PRECISION,
    RecurringCadenceUnitEnum,
    RecurringSeriesEntityTable,
    RecurringMatchSourceEnum,
    RecurringSeriesKindEnum,
    RecurringSeriesSourceEnum,
    RecurringSeriesUserStateEnum,
    TransactionEntityTable,
    TransactionEntryEntityTable
} from '@budgie/contracts';
import { beforeEach, expect, layer } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { buildRecurringActiveCondition, RecurringRefreshService, RecurringService } from '../src/index';
import { RecurringRepository } from '../src/repository/recurring.repository';

import {
    DEFAULT_INSTRUMENT_ID,
    JUNE,
    NOW,
    TestLayer,
    detectAt,
    seedCharges,
    seedDetectedSeries,
    seedMonthlyCharges,
    seedSavedSeries,
    setUserState,
    testDb,
    testSeedService
} from './test-context';

const SIX_MONTHS = [6, 5, 4, 3, 2, 1] as const;

const NETFLIX_INPUT = {
    kind: RecurringSeriesKindEnum.EXPENSE,
    title: 'Netflix',
    amount: 12 * PRECISION,
    instrumentId: DEFAULT_INSTRUMENT_ID,
    cadenceUnit: RecurringCadenceUnitEnum.MONTH,
    cadenceInterval: 1,
    anchorDate: new Date(2026, 5, 5)
} as const;

const withFreshLaunch = Effect.provide(Layer.fresh(Layer.merge(RecurringService.layer, RecurringRefreshService.layer)));

const refreshService = Effect.service(RecurringRefreshService);

const repository = Effect.service(RecurringRepository);

const seedYearlySeries = (title: string, userState: RecurringSeriesUserStateEnum) =>
    seedSavedSeries({
        merchantKey: title.toUpperCase(),
        title,
        amount: 12 * PRECISION,
        userState,
        lastSeenAt: new Date(2026, 0, 9),
        periodDays: 365
    });

const linkSeries = (seriesId: number, transactionId: number) =>
    Effect.flatMap(repository, items =>
        items.insertLink({ seriesId, transactionId, cycleDate: new Date(2026, 0, 9), matchedBy: RecurringMatchSourceEnum.AUTO })
    );

const liveLinks = Effect.flatMap(repository, items => items.findLinks);

const expectReadWithoutDetection = Effect.gen(function* () {
    const seed = yield* seedCharges();
    yield* seedMonthlyCharges(seed, 'NETFLIX', SIX_MONTHS, 5, 12);

    const data = yield* Effect.flatMap(RecurringService, service => service.calendar(2026, JUNE + 1, NOW));

    expect(data.forecastedEntriesByDay.size).toBe(0);
    expect(yield* (yield* repository).findAllSeries).toEqual([]);
});

const PAYEE_IBAN = 'AT611904300234573201';

const setIban = (transactionId: number) =>
    Db.query(database =>
        database
            .update(TransactionEntryEntityTable)
            .set({ toIban: PAYEE_IBAN })
            .where(eq(TransactionEntryEntityTable.transactionId, transactionId))
    );

const seedKeyFlip = Effect.fnUntraced(function* (userState: RecurringSeriesUserStateEnum) {
    const seed = yield* seedCharges();
    yield* seedMonthlyCharges(seed, 'NETFLIX', [6, 5, 4, 3], 5, 12);
    yield* detectAt(NOW);
    const [series] = yield* (yield* repository).findAllSeries;
    yield* setUserState(series.id, userState);
    yield* Effect.forEach([2, 1, 0], monthsAgo => Effect.flatMap(seed('NETFLIX', monthsAgo, 5, 12), setIban), { discard: true });
    yield* detectAt(NOW);

    return { seed, series };
});

beforeEach(() => Effect.runPromise(resetTestDb(testDb)));

layer(TestLayer)('recurringRefreshService', it => {
    it.effect('writes nothing on the second run', () =>
        Effect.gen(function* () {
            const seed = yield* seedCharges();
            yield* seedMonthlyCharges(seed, 'NETFLIX', SIX_MONTHS, 5, 12);
            const refresh = yield* refreshService;

            yield* detectAt(NOW);
            const firstRows = yield* (yield* repository).findAllSeries;
            const firstLinks = yield* liveLinks;
            yield* detectAt(NOW);
            yield* refresh.refresh(NOW);
            const rows = yield* (yield* repository).findAllSeries;

            expect(rows).toEqual(firstRows);
            expect(yield* liveLinks).toEqual(firstLinks);
            expect(rows).toHaveLength(1);
            expect(rows[0]).toMatchObject({
                source: RecurringSeriesSourceEnum.DETECTED,
                cadenceUnit: RecurringCadenceUnitEnum.MONTH,
                cadenceInterval: 1,
                amount: 12 * PRECISION,
                instrumentId: DEFAULT_INSTRUMENT_ID
            });
            expect(rows[0].confidence).toBeGreaterThanOrEqual(60);
        })
    );

    it.effect('runs full detection at most once per 24 hours', () =>
        Effect.gen(function* () {
            const seed = yield* seedCharges();
            yield* seedMonthlyCharges(seed, 'NETFLIX', SIX_MONTHS, 5, 12);
            const refresh = yield* refreshService;

            yield* refresh.refresh(NOW);
            yield* seedMonthlyCharges(seed, 'GYM', SIX_MONTHS, 9, 30);
            yield* refresh.refresh(new Date(NOW.getTime() + 3_600_000));
            expect((yield* (yield* repository).findAllSeries).map(row => row.title)).toEqual(['NETFLIX']);
            yield* refresh.refresh(new Date(NOW.getTime() + 25 * 3_600_000));
            const titles = (yield* (yield* repository).findAllSeries).map(row => row.title);

            expect(titles).toEqual(['NETFLIX', 'GYM']);
        }).pipe(withFreshLaunch)
    );

    it.effect('collapses concurrent triggers into a single detection', () =>
        Effect.gen(function* () {
            const seed = yield* seedCharges();
            yield* seedMonthlyCharges(seed, 'NETFLIX', SIX_MONTHS, 5, 12);
            const refresh = yield* refreshService;

            yield* Effect.all([refresh.refresh(NOW), refresh.refresh(NOW), refresh.refresh(NOW)], {
                concurrency: 'unbounded'
            });

            expect(yield* (yield* repository).findAllSeries).toHaveLength(1);
        }).pipe(withFreshLaunch)
    );

    it.effect('serves reads without detecting', () =>
        Effect.gen(function* () {
            const refresh = yield* refreshService;
            yield* refresh.refresh(NOW);
            yield* expectReadWithoutDetection;
        }).pipe(withFreshLaunch)
    );

    it.effect('runs only the incremental match on the first read and never a full detection', () =>
        expectReadWithoutDetection.pipe(withFreshLaunch)
    );

    it.effect('serves stored data when the initial refresh fails and retries it on the next read', () =>
        Effect.gen(function* () {
            const seed = yield* seedCharges();
            yield* seedMonthlyCharges(seed, 'NETFLIX', SIX_MONTHS, 5, 12);
            const service = yield* RecurringService;
            const manual = yield* service.createManual({
                kind: RecurringSeriesKindEnum.EXPENSE,
                title: 'NETFLIX',
                amount: 12 * PRECISION,
                instrumentId: DEFAULT_INSTRUMENT_ID,
                cadenceUnit: RecurringCadenceUnitEnum.MONTH,
                cadenceInterval: 1,
                anchorDate: new Date(2026, 5, 5)
            });
            yield* testDb.$client.unsafe(
                "CREATE TRIGGER block_links BEFORE INSERT ON recurring_series_transaction BEGIN SELECT RAISE(ABORT, 'blocked'); END"
            );

            const failed = yield* service.listSeries(NOW);
            yield* testDb.$client.unsafe('DROP TRIGGER block_links');
            const retried = yield* service.listSeries(NOW);

            expect(failed.map(item => [item.id, item.linkedCount])).toEqual([[manual.id, 0]]);
            expect(retried.map(item => [item.id, item.linkedCount])).toEqual([[manual.id, 1]]);
        }).pipe(withFreshLaunch)
    );

    it.effect('never rewrites identity or schedule of an edited series whose links were all re-validated away', () =>
        Effect.gen(function* () {
            const seed = yield* seedCharges();
            const oldIds = yield* seedMonthlyCharges(seed, 'NETFLIX', [5, 4, 3, 2], 5, 12);
            const service = yield* RecurringService;
            yield* detectAt(NOW);
            const [series] = yield* (yield* repository).findAllSeries;
            const anchorDate = new Date(2026, 0, 1);
            yield* service.update(series.id, { anchorDate });
            yield* Effect.forEach(oldIds, id =>
                Db.query(database =>
                    database.update(TransactionEntityTable).set({ deletedAt: new Date() }).where(eq(TransactionEntityTable.id, id))
                )
            );
            yield* seedMonthlyCharges(seed, 'NETFLIX', [3, 2, 1, 0], 9, 12);

            yield* detectAt(NOW);
            const rows = yield* (yield* repository).findAllSeries;

            expect(rows).toHaveLength(1);
            expect(rows[0]).toMatchObject({ id: series.id, anchorDate, merchantKey: series.merchantKey, periodDays: series.periodDays });
        })
    );

    it.effect('ignores transactions excluded from every series during detection', () =>
        Effect.gen(function* () {
            const seed = yield* seedCharges();
            const ids = yield* seedMonthlyCharges(seed, 'NETFLIX', [5, 4, 3, 2], 5, 12);
            const service = yield* RecurringService;
            yield* detectAt(NOW);
            const [series] = yield* (yield* repository).findAllSeries;
            const lastSeenBefore = series.lastSeenAt.getTime();

            yield* service.excludeTransaction(series.id, ids[3]);
            yield* detectAt(NOW);
            const [after] = yield* (yield* repository).findAllSeries;
            const links = yield* liveLinks;

            expect(after.lastSeenAt.getTime()).toBeLessThan(lastSeenBefore);
            expect(links.filter(link => !link.isExcluded)).toHaveLength(3);
            expect(links.find(link => link.transactionId === ids[3])).toMatchObject({ isExcluded: true });
        })
    );

    it.effect('drops AUTO links whose transaction was deleted or moved off its cycle', () =>
        Effect.gen(function* () {
            const seed = yield* seedCharges();
            const ids = yield* seedMonthlyCharges(seed, 'NETFLIX', SIX_MONTHS, 5, 12);
            yield* detectAt(NOW);

            yield* Db.query(database =>
                database.update(TransactionEntityTable).set({ deletedAt: new Date() }).where(eq(TransactionEntityTable.id, ids[0]))
            );
            yield* Db.query(database =>
                database
                    .update(TransactionEntityTable)
                    .set({ operatedAt: new Date(2026, 3, 25, 12) })
                    .where(eq(TransactionEntityTable.id, ids[2]))
            );
            yield* detectAt(NOW);
            const links = yield* liveLinks;

            expect(links).toHaveLength(4);
            expect(links.map(link => link.transactionId).sort((first, second) => first - second)).toEqual(
                [ids[1], ids[3], ids[4], ids[5]].sort((first, second) => first - second)
            );
        })
    );

    it.effect('lets soft-deleted series release their transactions to other series', () =>
        Effect.gen(function* () {
            const seed = yield* seedCharges();
            const ids = yield* seedMonthlyCharges(seed, 'NETFLIX', [2, 1, 0], 5, 12);
            const service = yield* RecurringService;
            const refresh = yield* refreshService;
            const first = yield* service.createManual(NETFLIX_INPUT);
            yield* refresh.matchRecent(NOW);
            const firstLinks = (yield* liveLinks).filter(link => link.seriesId === first.id);

            yield* service.remove(first.id);
            const second = yield* service.createManual(NETFLIX_INPUT);
            yield* refresh.matchRecent(NOW);
            const secondLinks = (yield* liveLinks).filter(link => link.seriesId === second.id);

            expect(firstLinks.map(link => link.transactionId).sort((first, second) => first - second)).toEqual(
                [ids[1], ids[2]].sort((first, second) => first - second)
            );
            expect(secondLinks.map(link => link.transactionId).sort((first, second) => first - second)).toEqual(
                [ids[1], ids[2]].sort((first, second) => first - second)
            );
        })
    );

    it.effect('never rewrites user-owned fields of confirmed series and follows detected prices', () =>
        Effect.gen(function* () {
            const service = yield* RecurringService;
            const { seed, detected: series } = yield* seedDetectedSeries();
            const edited = yield* service.update(series.id, {
                title: 'My streaming',
                categoryId: null,
                accountId: null,
                cadenceUnit: RecurringCadenceUnitEnum.MONTH,
                cadenceInterval: 1,
                endsAt: new Date(2027, 0, 5),
                reminderDaysBefore: 3
            });

            yield* seedMonthlyCharges(seed, 'NETFLIX', [1, 0], 5, 13);
            yield* detectAt(NOW);
            const [after] = yield* (yield* repository).findAllSeries;

            expect(edited.userState).toBe(RecurringSeriesUserStateEnum.CONFIRMED);
            expect(after).toMatchObject({
                id: series.id,
                title: 'My streaming',
                endsAt: new Date(2027, 0, 5),
                reminderDaysBefore: 3,
                anchorDate: series.anchorDate,
                userState: RecurringSeriesUserStateEnum.CONFIRMED
            });
            expect(after.amount).toBe(13 * PRECISION);
        })
    );

    it.effect('keeps a dismissed series dismissed while updating its observed facts', () =>
        Effect.gen(function* () {
            const service = yield* RecurringService;
            const { seed, detected: series } = yield* seedDetectedSeries();
            yield* setUserState(series.id, RecurringSeriesUserStateEnum.DISMISSED);

            yield* seedMonthlyCharges(seed, 'NETFLIX', [1, 0], 5, 12);
            yield* detectAt(NOW);
            const rows = yield* (yield* repository).findAllSeries;
            const items = yield* service.listSeries(NOW);

            expect(rows).toHaveLength(1);
            expect(rows[0]).toMatchObject({ id: series.id, userState: RecurringSeriesUserStateEnum.DISMISSED });
            expect(rows[0].lastSeenAt.getTime()).toBeGreaterThan(series.lastSeenAt.getTime());
            expect(items).toEqual([]);
        })
    );

    it.effect('leaves USER links and exclusions untouched', () =>
        Effect.gen(function* () {
            const seed = yield* seedCharges();
            const ids = yield* seedMonthlyCharges(seed, 'NETFLIX', SIX_MONTHS, 5, 12);
            const refresh = yield* refreshService;
            const service = yield* RecurringService;
            yield* detectAt(NOW);
            const [series] = yield* (yield* repository).findAllSeries;
            yield* service.excludeTransaction(series.id, ids[0]);
            yield* service.addTransaction(series.id, ids[1]);

            yield* detectAt(NOW);
            yield* refresh.matchRecent(NOW);
            const links = yield* liveLinks;

            expect(links.find(link => link.transactionId === ids[0])).toMatchObject({
                isExcluded: true,
                matchedBy: RecurringMatchSourceEnum.USER
            });
            expect(links.find(link => link.transactionId === ids[1])).toMatchObject({
                isExcluded: false,
                matchedBy: RecurringMatchSourceEnum.USER
            });
            expect(links.filter(link => link.transactionId === ids[0])).toHaveLength(1);
        })
    );

    it.effect('keeps manual history, user links, exclusions and the ledger across edits and repeated refreshes', () =>
        Effect.gen(function* () {
            const seed = yield* seedCharges();
            const ids = yield* seedMonthlyCharges(seed, 'NETFLIX', [1, 0], 5, 12);
            const excludedId = yield* seed('NETFLIX', 0, 6, 12);
            yield* seed('GROCERY', 0, 6, 12);
            yield* seed('SPOTIFY', 0, 7, 12);
            const service = yield* RecurringService;
            const refresh = yield* refreshService;
            const manual = yield* service.createManual(NETFLIX_INPUT);
            const dismissed = yield* service.createManual({ ...NETFLIX_INPUT, title: 'Grocery' });
            yield* service.addTransaction(manual.id, ids[0]);
            yield* service.excludeTransaction(manual.id, excludedId);
            yield* setUserState(dismissed.id, RecurringSeriesUserStateEnum.DISMISSED);
            const ledger = Effect.all([
                Db.query(database => database.select().from(TransactionEntityTable)),
                Db.query(database => database.select().from(TransactionEntryEntityTable))
            ]);
            const ledgerBefore = yield* ledger;

            yield* refresh.matchRecent(NOW);
            const firstLinks = yield* liveLinks;
            yield* service.update(manual.id, { amount: 13 * PRECISION });
            yield* refresh.matchRecent(NOW);
            yield* detectAt(NOW);
            const detail = yield* service.getSeriesDetail(manual.id, NOW);
            const calendar = yield* service.calendar(2026, JUNE, NOW);

            expect(
                firstLinks
                    .map(link => [link.seriesId, link.transactionId, link.matchedBy, link.isExcluded])
                    .sort((first, second) => Number(first[1]) - Number(second[1]))
            ).toEqual([
                [manual.id, ids[0], RecurringMatchSourceEnum.USER, false],
                [manual.id, ids[1], RecurringMatchSourceEnum.AUTO, false],
                [manual.id, excludedId, RecurringMatchSourceEnum.USER, true]
            ]);
            expect(yield* liveLinks).toEqual(firstLinks);
            expect(detail.series.nativeAmount).toBe(13 * PRECISION);
            expect([...calendar.forecastedEntriesByDay.values()].flat().filter(item => item.seriesId === manual.id)).toEqual([]);
            expect(detail.history.map(item => [item.transactionId, item.isExcluded])).toEqual([
                [excludedId, true],
                [ids[1], false],
                [ids[0], false]
            ]);
            expect(calendar.entriesByDay.get(5)?.map(item => [item.seriesId, item.latestTransactionId])).toEqual([[manual.id, ids[1]]]);
            expect(yield* ledger).toEqual(ledgerBefore);
        })
    );

    it.effect('keeps a dismissed stream dismissed when the detector assigns it another cadence', () =>
        Effect.gen(function* () {
            const service = yield* RecurringService;
            const seed = yield* seedCharges();
            yield* seedMonthlyCharges(seed, 'NETFLIX', SIX_MONTHS, 5, 12);
            yield* detectAt(NOW);
            const [series] = yield* (yield* repository).findAllSeries;
            yield* Db.query(database =>
                database
                    .update(RecurringSeriesEntityTable)
                    .set({ userState: RecurringSeriesUserStateEnum.DISMISSED, cadenceInterval: 2, periodDays: 61 })
                    .where(eq(RecurringSeriesEntityTable.id, series.id))
            );

            yield* detectAt(NOW);
            const rows = yield* (yield* repository).findAllSeries;

            expect(rows.map(row => [row.id, row.userState])).toEqual([[series.id, RecurringSeriesUserStateEnum.DISMISSED]]);
            expect(yield* service.listSeries(NOW)).toEqual([]);
        })
    );

    it.effect('keeps the row id of a suggestion whose payee key flips from its title to an IBAN and matches both keys', () =>
        Effect.gen(function* () {
            const { seed, series } = yield* seedKeyFlip(RecurringSeriesUserStateEnum.SUGGESTED);
            yield* seed('NETFLIX', -1, 5, 12);
            yield* (yield* refreshService).matchRecent(new Date(2026, 6, 8, 12));
            const rows = yield* (yield* repository).findAllSeries;

            expect(rows.map(row => [row.id, row.merchantKey])).toEqual([[series.id, `EXPENSE|1|${PAYEE_IBAN}|${12 * PRECISION}`]]);
            expect((yield* liveLinks).filter(link => link.seriesId === series.id && !link.isExcluded)).toHaveLength(8);
        })
    );

    it.effect('keeps a dismissed stream dismissed when its payee key flips from its title to an IBAN', () =>
        Effect.gen(function* () {
            const { series } = yield* seedKeyFlip(RecurringSeriesUserStateEnum.DISMISSED);
            const rows = yield* (yield* repository).findAllSeries;

            expect(rows.map(row => [row.id, row.userState])).toEqual([[series.id, RecurringSeriesUserStateEnum.DISMISSED]]);
            expect(yield* Effect.flatMap(RecurringService, service => service.listSeries(NOW))).toEqual([]);
        })
    );

    it.effect('drops detected suggestions it no longer finds and keeps owned, dismissed, user-linked and budgeted rows', () =>
        Effect.gen(function* () {
            const items = yield* repository;
            const seed = yield* seedCharges();
            yield* seedMonthlyCharges(seed, 'NETFLIX', SIX_MONTHS, 5, 12);
            const [autoLinked, userLinked] = yield* seedMonthlyCharges(seed, 'CORNER SHOP', [4, 2], 9, 7);
            const saved = (title: string, userState: RecurringSeriesUserStateEnum) =>
                seedSavedSeries({
                    merchantKey: title.toUpperCase(),
                    title,
                    amount: 7 * PRECISION,
                    userState,
                    lastSeenAt: new Date(2026, 3, 9)
                });
            const legacy = yield* saved('Corner shop', RecurringSeriesUserStateEnum.SUGGESTED);
            yield* saved('Gym', RecurringSeriesUserStateEnum.CONFIRMED);
            yield* saved('Bakery', RecurringSeriesUserStateEnum.DISMISSED);
            const withUserLink = yield* saved('Market', RecurringSeriesUserStateEnum.SUGGESTED);
            const budgeted = yield* saved('Insurance', RecurringSeriesUserStateEnum.SUGGESTED);
            yield* items.insertLink({
                seriesId: legacy.id,
                transactionId: autoLinked,
                cycleDate: new Date(2026, 1, 9),
                matchedBy: RecurringMatchSourceEnum.AUTO
            });
            yield* items.insertLink({
                seriesId: withUserLink.id,
                transactionId: userLinked,
                cycleDate: new Date(2026, 3, 9),
                matchedBy: RecurringMatchSourceEnum.USER
            });
            const { id: categoryId } = yield* testSeedService.category('Insurance');
            yield* Db.query(database =>
                database
                    .insert(BudgetEntityTable)
                    .values({
                        name: 'Main',
                        period: BudgetPeriodEnum.MONTHLY,
                        periodStartDay: 1,
                        useLastDayOfMonth: false,
                        overallLimit: 100 * PRECISION,
                        otherLimit: 10 * PRECISION,
                        instrumentId: DEFAULT_INSTRUMENT_ID
                    })
                    .returning()
            ).pipe(
                Effect.flatMap(([budget]) =>
                    Db.query(database =>
                        database.insert(BudgetSinkingFundEntityTable).values({
                            budgetId: budget.id,
                            name: 'Insurance',
                            categoryId,
                            targetAmount: 7 * PRECISION,
                            dueAt: new Date(2026, 11, 1),
                            recurringSeriesId: budgeted.id
                        })
                    )
                )
            );

            yield* detectAt(NOW);

            expect((yield* items.findAllSeries).map(row => row.title).sort()).toEqual(['Bakery', 'Gym', 'Insurance', 'Market', 'NETFLIX']);
            expect((yield* items.findLinks).some(link => link.seriesId === legacy.id)).toBe(false);
        })
    );

    it.effect('keeps synced suggestions it never linked and suggestions with a reminder, and drops bare-key leftovers', () =>
        Effect.gen(function* () {
            const items = yield* repository;
            const seed = yield* seedCharges();
            const [transactionId] = yield* seedMonthlyCharges(seed, 'CORNER SHOP', [2], 9, 7);
            const saved = (merchantKey: string, title: string) =>
                seedSavedSeries({
                    merchantKey,
                    title,
                    amount: 7 * PRECISION,
                    userState: RecurringSeriesUserStateEnum.SUGGESTED,
                    lastSeenAt: new Date(2026, 3, 9)
                });
            yield* saved(`EXPENSE|1|SYNCED PAYEE|${7 * PRECISION}`, 'Synced');
            yield* saved('BARE PAYEE', 'Bare');
            const reminded = yield* saved(`EXPENSE|1|CORNER SHOP|${7 * PRECISION}`, 'Reminded');
            yield* items.updateSeries(reminded.id, { reminderDaysBefore: 2 });
            yield* items.insertLink({
                seriesId: reminded.id,
                transactionId,
                cycleDate: new Date(2026, 3, 9),
                matchedBy: RecurringMatchSourceEnum.AUTO
            });

            yield* detectAt(NOW);

            expect((yield* items.findAllSeries).map(row => row.title).sort()).toEqual(['Reminded', 'Synced']);
        })
    );

    it.effect('counts a suggested detected series as active only with a live link, and a confirmed one without links', () =>
        Effect.gen(function* () {
            const seed = yield* seedCharges();
            const [transactionId] = yield* seedMonthlyCharges(seed, 'CORNER SHOP', [2], 9, 7);
            const linked = yield* seedYearlySeries('Linked', RecurringSeriesUserStateEnum.SUGGESTED);
            yield* seedYearlySeries('Unlinked', RecurringSeriesUserStateEnum.SUGGESTED);
            yield* seedYearlySeries('Confirmed', RecurringSeriesUserStateEnum.CONFIRMED);
            yield* linkSeries(linked.id, transactionId);

            const active = yield* Effect.flatMap(repository, items =>
                items.findSeriesRows(DEFAULT_INSTRUMENT_ID, LanguageEnum.EN, buildRecurringActiveCondition())
            );

            expect(active.map(row => row.title).sort()).toEqual(['Confirmed', 'Linked']);
        })
    );
});
