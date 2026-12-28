import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { makeTestDatabase } from '@budgie-at/test-kit';
import {
    Db,
    DbError,
    DefaultCategoryTranslationEntityTable,
    LanguageEnum,
    TransactionEntityTable,
    TransactionViewRepository,
    transactionFilters
} from '@budgie/contracts';
import * as SqliteClient from '@effect/sql-sqlite-node/SqliteClient';
import { describe, expect, it, vi } from '@effect/vitest';
import { asc, eq } from 'drizzle-orm';
import { SQLiteDialect } from 'drizzle-orm/sqlite-core';
import { withReplicas } from 'drizzle-orm/sqlite-core/effect';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';

import { getErrorMessage } from '@rnw-community/shared';

import { TestLayer, seed, testDb } from '../../harness';

import type { DB } from '@budgie/contracts';

const LANGUAGES = Object.values(LanguageEnum);
const MISSING_ID = 999_999;
const OPERATED_AT = new Date('2026-03-02T12:00:00Z');

const copyDatabase = Effect.map(
    Effect.acquireRelease(
        Effect.sync(() => mkdtempSync(join(tmpdir(), 'budgie-by-id-plan-'))),
        directory =>
            Effect.sync(() => {
                rmSync(directory, { recursive: true, force: true });
            })
    ),
    directory => join(directory, 'budgie.db')
).pipe(Effect.tap(path => testDb.$client.unsafe('VACUUM INTO ?', [path])));

const openDatabase = Effect.gen(function* () {
    const filename = yield* copyDatabase;
    const statements: Array<{ readonly connection: string; readonly sql: string; readonly params: ReadonlyArray<unknown> | undefined }> =
        [];
    const mutations: string[] = [];
    const open = Effect.fnUntraced(function* (connection: string) {
        const client = yield* SqliteClient.make({ filename, prepareCacheSize: 0 });
        const database = yield* makeTestDatabase(
            client,
            (sql, params) => statements.push({ connection, sql, params }),
            mutation => Effect.sync(() => void mutations.push(...mutation.tables))
        );

        return database.$primary;
    });
    const writer = yield* open('writer');
    const readers: [DB['$primary'], DB['$primary']] = [yield* open('reader-0'), yield* open('reader-1')];
    let reads = 0;
    const database = withReplicas(writer, readers, () => {
        reads += 1;

        return readers[reads % readers.length];
    });

    return { database, statements, mutations };
});

const readById = (id: number, language: LanguageEnum) =>
    Effect.flatMap(TransactionViewRepository, repository => repository.getById(id, language));

const readInline = (id: number, language: LanguageEnum) =>
    Db.query(db =>
        db.query.TransactionEntityTable.findFirst({
            where: { id, deletedAt: { isNull: true } },
            with: transactionFilters.buildFullTransactionRelations(language)
        })
    );

const watchCompilations = Effect.acquireRelease(
    Effect.sync(() => vi.spyOn(SQLiteDialect.prototype, 'buildRelationalQuery')),
    build => Effect.sync(() => void build.mockRestore())
).pipe(Effect.map(build => () => build.mock.calls.filter(([config]) => config.table === TransactionEntityTable).length));

const seedExpenses = Effect.gen(function* () {
    const [translation] = yield* testDb.select().from(DefaultCategoryTranslationEntityTable).limit(1);
    const { categoryId } = translation;
    const account = yield* seed.account({ deadline: OPERATED_AT, isActive: false });
    const tag = yield* seed.tag('Trip');
    const first = yield* seed.manualExpense({
        accountId: account.id,
        amount: 5_000_000,
        operatedAt: OPERATED_AT,
        categoryId,
        title: 'First'
    });
    const second = yield* seed.manualExpense({ accountId: account.id, amount: 7_000_000, operatedAt: OPERATED_AT, title: 'Second' });
    const deleted = yield* seed.manualExpense({ accountId: account.id, amount: 1_000_000, operatedAt: OPERATED_AT, title: 'Deleted' });

    yield* seed.transactionTag(first.id, tag.id);
    yield* testDb.update(TransactionEntityTable).set({ deletedAt: OPERATED_AT }).where(eq(TransactionEntityTable.id, deleted.id));

    return { categoryId, firstId: first.id, secondId: second.id, deletedId: deleted.id };
});

const renameFirst = (id: number, title: string) =>
    Db.query(db => db.update(TransactionEntityTable).set({ title }).where(eq(TransactionEntityTable.id, id)));

describe('transaction/transaction-by-id-plan', () => {
    it.effect('sends the inline query text and parameters and returns the same row on every connection and language', () =>
        Effect.gen(function* () {
            const { firstId, secondId, deletedId } = yield* seedExpenses;
            const { database, statements } = yield* openDatabase;
            const compare = Effect.fnUntraced(function* (id: number, language: LanguageEnum) {
                const expected = yield* readInline(id, language);
                const actual = yield* readById(id, language);
                const [inline, planned] = statements.slice(-2);

                expect(actual).toStrictEqual(expected);
                expect(planned.sql).toBe(inline.sql);
                expect(planned.params).toStrictEqual(inline.params);
            });
            const compareAll = Effect.forEach([firstId, secondId, deletedId, MISSING_ID, firstId], id =>
                Effect.forEach(LANGUAGES, language => compare(id, language))
            );

            yield* compareAll.pipe(
                Effect.andThen(Db.transaction(compareAll)),
                Effect.andThen(compareAll),
                Effect.provideService(Db, database)
            );
        }).pipe(Effect.scoped, Effect.provide(TestLayer))
    );

    it.effect('compiles once per reader connection and language and keeps every translation apart', () =>
        Effect.gen(function* () {
            const { categoryId, firstId, secondId } = yield* seedExpenses;
            const { database } = yield* openDatabase;
            const countCompilations = yield* watchCompilations;
            const languagesByReader = LANGUAGES.flatMap(language => database.$replicas.map(() => language));
            const readTitles = Effect.forEach(languagesByReader, language =>
                Effect.map(readById(firstId, language), transaction => transaction?.entries[0]?.category?.title)
            );
            const translations = yield* testDb
                .select()
                .from(DefaultCategoryTranslationEntityTable)
                .where(eq(DefaultCategoryTranslationEntityTable.categoryId, categoryId))
                .orderBy(asc(DefaultCategoryTranslationEntityTable.language));
            const expected = languagesByReader.map(language => translations.find(row => row.language === language)?.title);

            yield* Effect.gen(function* () {
                expect(new Set(expected).size).toBeGreaterThan(1);
                expect(yield* readTitles).toStrictEqual(expected);
                expect(countCompilations()).toBe(LANGUAGES.length * database.$replicas.length);

                expect(yield* readTitles).toStrictEqual(expected);
                yield* Effect.forEach([firstId, secondId, MISSING_ID], id => readById(id, LanguageEnum.EN));
                expect(countCompilations()).toBe(LANGUAGES.length * database.$replicas.length);
            }).pipe(Effect.provideService(Db, database));
        }).pipe(Effect.scoped, Effect.provide(TestLayer))
    );

    it.effect('reads its own writes in nested transactions, then leaves the writer and its plan behind', () =>
        Effect.gen(function* () {
            const { firstId } = yield* seedExpenses;
            const { database, statements, mutations } = yield* openDatabase;
            const countCompilations = yield* watchCompilations;
            const readTitle = Effect.map(readById(firstId, LanguageEnum.EN), transaction => transaction?.title);
            const connectionsOf = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
                Effect.suspend(() => {
                    statements.length = 0;

                    return Effect.map(effect, value => ({ value, connections: [...new Set(statements.map(item => item.connection))] }));
                });
            const writeAndRead = Db.transaction(
                Effect.andThen(renameFirst(firstId, 'Outer'), Db.transaction(Effect.andThen(renameFirst(firstId, 'Inner'), readTitle)))
            );

            yield* Effect.gen(function* () {
                yield* Effect.andThen(readTitle, readTitle);
                const rolledBack = yield* connectionsOf(Effect.exit(Db.transaction(Effect.andThen(writeAndRead, Effect.interrupt))));

                expect(Exit.isFailure(rolledBack.value)).toBe(true);
                expect(rolledBack.connections).toStrictEqual(['writer']);
                expect(yield* Effect.all([readTitle, readTitle])).toStrictEqual(['First', 'First']);

                const compiled = countCompilations();

                expect(yield* connectionsOf(writeAndRead)).toStrictEqual({ value: 'Inner', connections: ['writer'] });
                expect(yield* connectionsOf(writeAndRead)).toStrictEqual({ value: 'Inner', connections: ['writer'] });
                expect(countCompilations()).toBe(compiled + 2);

                const outside = yield* connectionsOf(Effect.all([readTitle, readTitle]));

                expect(outside.value).toStrictEqual(['Inner', 'Inner']);
                expect(outside.connections.toSorted()).toStrictEqual(['reader-0', 'reader-1']);
                expect(countCompilations()).toBe(compiled + 2);
                expect(new Set(mutations)).toStrictEqual(new Set(['transactions']));
            }).pipe(Effect.provideService(Db, database));
        }).pipe(Effect.scoped, Effect.provide(TestLayer))
    );

    it.effect('reads the replacement database after a swap closes the old connections', () =>
        Effect.gen(function* () {
            const { firstId } = yield* seedExpenses;
            const readTwice = Effect.all([readById(firstId, LanguageEnum.EN), readById(firstId, LanguageEnum.EN)]).pipe(
                Effect.map(rows => rows.map(row => row?.title))
            );
            const readFrom = Effect.scoped(
                Effect.flatMap(openDatabase, ({ database }) => readTwice.pipe(Effect.provideService(Db, database)))
            );

            expect(yield* readFrom).toStrictEqual(['First', 'First']);
            yield* renameFirst(firstId, 'Restored');
            expect(yield* readFrom).toStrictEqual(['Restored', 'Restored']);
        }).pipe(Effect.scoped, Effect.provide(TestLayer))
    );

    it.effect('keeps concurrent parameters apart and never shares rows between reads', () =>
        Effect.gen(function* () {
            const { firstId, secondId } = yield* seedExpenses;
            const { database } = yield* openDatabase;
            const ids = Array.from({ length: 60 }, (_, index) => [firstId, secondId, MISSING_ID][index % 3]);

            yield* Effect.gen(function* () {
                const expected = yield* readInline(firstId, LanguageEnum.EN);
                const rows = yield* Effect.forEach(ids, id => Effect.yieldNow.pipe(Effect.andThen(readById(id, LanguageEnum.EN))), {
                    concurrency: 'unbounded'
                });

                expect(rows.map(row => row?.id)).toStrictEqual(ids.map(id => (id === MISSING_ID ? undefined : id)));
                rows.forEach(row => {
                    row?.entries.splice(0);
                    row?.operatedAt.setTime(0);
                    Object.assign(row?.fromAccount ?? {}, { title: 'Changed by a caller' });
                });
                expect(yield* readById(firstId, LanguageEnum.EN)).toStrictEqual(expected);
                expect(yield* readById(firstId, LanguageEnum.EN)).toStrictEqual(expected);
            }).pipe(Effect.provideService(Db, database));
        }).pipe(Effect.scoped, Effect.provide(TestLayer))
    );

    it.effect('reports the inline query on failure and still reads after an interrupted read', () =>
        Effect.gen(function* () {
            const { firstId } = yield* seedExpenses;
            const { database } = yield* openDatabase;

            yield* Effect.gen(function* () {
                yield* Effect.all([readById(firstId, LanguageEnum.EN), readById(firstId, LanguageEnum.EN)]);
                const fiber = yield* Effect.forkChild(Effect.forever(readById(firstId, LanguageEnum.EN)));

                yield* Effect.yieldNow;
                yield* Fiber.interrupt(fiber);
                expect((yield* readById(firstId, LanguageEnum.EN))?.title).toBe('First');

                yield* database.$client.unsafe('ALTER TABLE transaction_receipts RENAME TO moved_receipts');
                const actual = yield* Effect.flip(readById(firstId, LanguageEnum.EN));
                const expected = yield* Effect.flip(readInline(firstId, LanguageEnum.EN));

                expect(actual).toBeInstanceOf(DbError);
                expect(getErrorMessage(actual.cause)).toBe(getErrorMessage(expected.cause));
            }).pipe(Effect.provideService(Db, database));
        }).pipe(Effect.scoped, Effect.provide(TestLayer))
    );
});
