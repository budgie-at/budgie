import { assertStoredBalancesMatchLedger } from '@budgie-at/test-kit';
import {
    AccountRepository,
    CategoryRepository,
    Db,
    InstrumentRepository,
    PRECISION,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionEntryTypeEnum,
    TransactionRepository,
    TransactionTypeEnum
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { ExporterService } from '../src/export/service/exporter.service';
import { IMPORT_PRESETS } from '../src/import/constant/import-presets.constant';
import { ImportPresetEnum } from '../src/import/enum/import-preset.enum';
import { ImportRowError } from '../src/import/error/import-row.error';
import { ImporterService } from '../src/import/service/importer.service';

import { TestLayer } from './import-export-test-layer';

const budgieCsv = [
    'externalId,toAccount,toAmount,toCurrency,fromAccount,fromAmount,fromCurrency,category,operatedAt,comment,mcc',
    'e-1,Cash,-12.5,USD,,,,Groceries,01/15/2026 12:30:00,Milk,',
    'e-2,Cash,1000,USD,,,,Salary,01/16/2026 09:00:00,January,',
    'e-3,Savings,92,EUR,Cash,100,USD,,01/17/2026 18:45:10,Move,'
].join('\n');

const snapshotTransactions = Effect.gen(function* () {
    const transactionRepository = yield* TransactionRepository;
    const accountRepository = yield* AccountRepository;
    const categoryRepository = yield* CategoryRepository;
    const accounts = yield* accountRepository.getAll;
    const categories = yield* categoryRepository.findAllNonSystem;
    const transactions = yield* transactionRepository.getOwnAfter(null, 100);
    const instrumentIdByAccountId = new Map(accounts.map(account => [account.id, account.instrumentId]));
    const categoryTitleById = new Map(categories.map(category => [category.id, category.title]));

    return [...transactions]
        .sort((left, right) => left.operatedAt.getTime() - right.operatedAt.getTime())
        .map(transaction => ({
            type: transaction.type,
            operatedAt: transaction.operatedAt.getTime(),
            comment: transaction.comment,
            externalId: transaction.externalId,
            entries: [...transaction.entries]
                .sort((left, right) => left.type.localeCompare(right.type))
                .map(entry => ({
                    type: entry.type,
                    amount: entry.amount,
                    instrumentId: instrumentIdByAccountId.get(entry.accountId),
                    category: categoryTitleById.get(entry.categoryId ?? 0) ?? null
                }))
        }));
});

describe('import-export', () => {
    it.live('exporting then importing yields the same transactions', () =>
        Effect.gen(function* () {
            const importerService = yield* ImporterService;
            const exporterService = yield* ExporterService;

            const firstImport = yield* importerService.replaceAll(IMPORT_PRESETS[ImportPresetEnum.Budgie], budgieCsv);
            const imported = yield* snapshotTransactions;
            const exportedCsv = yield* exporterService.exportToCsv();
            const secondImport = yield* importerService.replaceAll(IMPORT_PRESETS[ImportPresetEnum.Budgie], exportedCsv);

            expect(firstImport.rowErrors).toEqual([]);
            expect(secondImport.rowErrors).toEqual([]);
            expect(new Set(imported.map(transaction => transaction.type))).toEqual(
                new Set([TransactionTypeEnum.EXPENSE, TransactionTypeEnum.INCOME, TransactionTypeEnum.TRANSFER])
            );
            expect(yield* snapshotTransactions).toEqual(imported);
            yield* assertStoredBalancesMatchLedger(yield* Db);
        }).pipe(Effect.provide(TestLayer))
    );

    it.live('keeps an unnamed account apart from one named after its currency', () =>
        Effect.gen(function* () {
            const importerService = yield* ImporterService;
            const accountRepository = yield* AccountRepository;
            const csv = [budgieCsv.split('\n')[0], 'e-1,,7,USD,,,,,01/15/2026 12:30:00,,', 'e-2,USD,3,USD,,,,,01/16/2026 12:30:00,,'].join(
                '\n'
            );

            yield* importerService.replaceAll(IMPORT_PRESETS[ImportPresetEnum.Budgie], csv);

            expect((yield* accountRepository.getAll).map(account => account.title)).toEqual(['USD', 'USD']);
        }).pipe(Effect.provide(TestLayer))
    );

    it.live('keeps account names through repeated export and import', () =>
        Effect.gen(function* () {
            const importerService = yield* ImporterService;
            const exporterService = yield* ExporterService;
            const accountRepository = yield* AccountRepository;
            const instrumentRepository = yield* InstrumentRepository;
            const database = yield* Db;
            const preset = IMPORT_PRESETS[ImportPresetEnum.Budgie];
            const csv = [
                budgieCsv.split('\n')[0],
                'e-1,Cash,-10,USD,,,,,01/15/2026 12:30:00,,',
                'e-2,cash,30,USD,,,,,01/16/2026 12:30:00,,',
                'e-3,Cash,5,EUR,,,,,01/17/2026 12:30:00,,',
                'e-4,Savings,92,EUR,Cash,100,USD,,01/18/2026 12:30:00,,'
            ].join('\n');
            const snapshotAccounts = Effect.gen(function* () {
                const codes = new Map((yield* instrumentRepository.getAll).map(instrument => [instrument.id, instrument.code]));
                const accounts = yield* accountRepository.getAll;
                const balances = yield* database.$client.unsafe<{ readonly accountId: number; readonly amount: number }>(
                    'SELECT account_id AS accountId, amount FROM account_balances'
                );

                return accounts
                    .map(account => {
                        const balance = balances.find(({ accountId }) => accountId === account.id)?.amount ?? 0;

                        return `${account.title} ${codes.get(account.instrumentId)} ${balance / PRECISION}`;
                    })
                    .sort();
            });

            yield* importerService.replaceAll(preset, csv);

            for (let round = 0; round < 3; round += 1) {
                expect(yield* snapshotAccounts).toEqual(['Cash EUR 5', 'Cash USD 120', 'Savings EUR -92']);
                yield* assertStoredBalancesMatchLedger(database);
                const { rowErrors } = yield* importerService.replaceAll(preset, yield* exporterService.exportToCsv());
                expect(rowErrors).toEqual([]);
            }
        }).pipe(Effect.provide(TestLayer))
    );

    it.live.each([
        { side: 'fromAccountId', type: TransactionEntryTypeEnum.CREDIT, balance: -2 },
        { side: 'fromAccountId', type: TransactionEntryTypeEnum.FEE, balance: -2 },
        { side: 'toAccountId', type: TransactionEntryTypeEnum.DEBIT, balance: 2 }
    ] as const)('keeps the balance of a transfer that lost its other side: $side, $type', ({ side, type, balance }) =>
        Effect.gen(function* () {
            const database = yield* Db;
            const importerService = yield* ImporterService;
            const exporterService = yield* ExporterService;
            const transactionRepository = yield* TransactionRepository;
            const preset = IMPORT_PRESETS[ImportPresetEnum.Budgie];
            const balances = database.$client.unsafe<{ readonly amount: number }>('SELECT amount FROM account_balances');

            yield* importerService.replaceAll(preset, budgieCsv.split('\n').slice(0, 2).join('\n'));
            const [
                {
                    entries: [{ accountId }]
                }
            ] = yield* transactionRepository.getOwnAfter(null, 1);

            yield* database
                .update(TransactionEntityTable)
                .set({ type: TransactionTypeEnum.TRANSFER, fromAccountId: null, toAccountId: null, [side]: accountId });
            yield* database.update(TransactionEntryEntityTable).set({ type, amount: 2 * PRECISION });

            const { rowErrors } = yield* importerService.replaceAll(preset, yield* exporterService.exportToCsv());

            expect(rowErrors).toEqual([]);
            expect(yield* balances).toEqual([{ amount: balance * PRECISION }]);
            yield* assertStoredBalancesMatchLedger(database);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('a malformed row is reported as a typed failure and the rest is imported', () =>
        Effect.gen(function* () {
            const importerService = yield* ImporterService;
            const csv = [
                budgieCsv.split('\n')[0],
                'e-1,Cash,-5,USD,,,,Food,01/15/2026 12:30:00,,',
                'e-2,Cash,abc,USD,,,,Food,01/15/2026 12:30:00,,'
            ].join('\n');

            const { transactions, rowErrors } = yield* importerService.replaceAll(IMPORT_PRESETS[ImportPresetEnum.Budgie], csv);

            expect(transactions).toHaveLength(1);
            expect(rowErrors).toHaveLength(1);
            expect(rowErrors[0]).toBeInstanceOf(ImportRowError);
            expect(rowErrors[0]._tag).toBe('ImportRowError');
            expect(rowErrors[0].message).toBe('To Amount "abc" is invalid');
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('the SmartBudget preset maps its columns', () =>
        Effect.gen(function* () {
            const importerService = yield* ImporterService;
            const csv = [
                'Порядковый номер,Счёт,Сумма,Валюта,Счёт_1,Сумма 2,Валюта 2,Категория,Дата,Описание,Запланировано',
                '7,Карта,-42,USD,,,,Кафе,2026-02-03,Обед,0'
            ].join('\n');

            const { transactions, rowErrors } = yield* importerService.replaceAll(IMPORT_PRESETS[ImportPresetEnum.SmartBudget], csv);
            const [snapshot] = yield* snapshotTransactions;

            expect(rowErrors).toEqual([]);
            expect(transactions).toHaveLength(1);
            expect(snapshot).toMatchObject({
                type: TransactionTypeEnum.EXPENSE,
                externalId: '7',
                comment: 'Обед',
                operatedAt: new Date(2026, 1, 3).getTime(),
                entries: [{ category: 'кафе' }]
            });
        }).pipe(Effect.provide(TestLayer))
    );
});
