import {
    AccountRepository,
    CategoryRepository,
    InstrumentRepository,
    MccCategoryRepository,
    TransactionEntryEntityInterface,
    TransactionEntryTypeEnum,
    TransactionRepository,
    TransactionTypeEnum,
    TransactionWithEntriesEntityInterface,
    YIELD_TO_UI,
    convertFromMicroUnits,
    isOutflowEntryType
} from '@budgie/contracts';
import { format } from 'date-fns/format';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import Papa from 'papaparse';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { ExportRowInterface } from '../interface/export-row.interface';

import type { ExportLookupInterface } from '../interface/export-lookup.interface';

export class ExporterService extends Context.Service<ExporterService>()('@budgie/import-export/ExporterService', {
    make: Effect.gen(function* () {
        const accountRepository = yield* AccountRepository;
        const categoryRepository = yield* CategoryRepository;
        const instrumentRepository = yield* InstrumentRepository;
        const mccCategoryRepository = yield* MccCategoryRepository;
        const transactionRepository = yield* TransactionRepository;
        const batchSize = 750;
        const csvColumns = [
            'title',
            'externalId',
            'toAccount',
            'toAmount',
            'toCurrency',
            'fromAccount',
            'fromAmount',
            'fromCurrency',
            'category',
            'operatedAt',
            'comment',
            'mcc'
        ];
        const toMap = <T extends { readonly id: number }>(items: readonly T[]): Map<number, T> =>
            new Map(items.map(item => [item.id, item]));

        const mapEntry = (
            transaction: TransactionWithEntriesEntityInterface,
            entry: TransactionEntryEntityInterface,
            lookup: ExportLookupInterface
        ): ExportRowInterface => {
            const account = lookup.accounts.get(entry.accountId);
            const instrument = isDefined(account) ? lookup.instruments.get(account.instrumentId) : null;
            const category = isDefined(entry.categoryId) ? lookup.categories.get(entry.categoryId) : null;
            const mccCategory = isDefined(entry.mccCategoryId) ? lookup.mccCategories.get(entry.mccCategoryId) : null;
            const signedAmount = isOutflowEntryType(entry.type) ? -entry.amount : entry.amount;

            return {
                title: transaction.title,
                externalId: entry.externalId ?? transaction.externalId ?? '',
                toAccount: account?.title ?? '',
                toAmount: String(convertFromMicroUnits(signedAmount)),
                toCurrency: instrument?.code ?? '',
                fromAccount: '',
                fromAmount: '',
                fromCurrency: '',
                category: category?.title ?? '',
                operatedAt: format(transaction.operatedAt, 'MM/dd/yyyy HH:mm:ss'),
                comment: transaction.comment,
                mcc: mccCategory?.mcc ?? ''
            };
        };

        const mapTransaction = (
            transaction: TransactionWithEntriesEntityInterface,
            lookup: ExportLookupInterface
        ): ExportRowInterface[] => {
            const outgoing = transaction.entries.find(entry => entry.type === TransactionEntryTypeEnum.CREDIT);
            const incoming = transaction.entries.find(entry => entry.type === TransactionEntryTypeEnum.DEBIT);

            if (transaction.type !== TransactionTypeEnum.TRANSFER || !isDefined(outgoing) || !isDefined(incoming)) {
                return transaction.entries.map(entry => mapEntry(transaction, entry, lookup));
            }

            const incomingRow = mapEntry(transaction, incoming, lookup);

            return [
                {
                    ...mapEntry(transaction, outgoing, lookup),
                    externalId: transaction.externalId ?? '',
                    toAmount: String(convertFromMicroUnits(outgoing.amount)),
                    fromAccount: incomingRow.toAccount,
                    fromAmount: incomingRow.toAmount,
                    fromCurrency: incomingRow.toCurrency,
                    mcc: ''
                },
                ...transaction.entries
                    .filter(entry => entry !== outgoing && entry !== incoming)
                    .map(entry => mapEntry(transaction, entry, lookup))
            ];
        };

        const processTransactionsInBatches = Effect.fn('ExporterService.processTransactionsInBatches')(function* (
            lookup: ExportLookupInterface
        ) {
            const rows: ExportRowInterface[] = [];
            let transactions = yield* transactionRepository.getAllAfter(null, batchSize);

            while (isNotEmptyArray(transactions)) {
                for (const transaction of transactions) {
                    rows.push(...mapTransaction(transaction, lookup));
                }

                yield* YIELD_TO_UI;
                transactions = yield* transactionRepository.getAllAfter(transactions[transactions.length - 1].id, batchSize);
            }

            return rows;
        });

        return {
            exportToCsv: Effect.fn('ExporterService.exportToCsv')(function* () {
                const [accounts, deletedAccounts, categories, instruments, mccCategories] = yield* Effect.all(
                    [
                        accountRepository.getAll,
                        accountRepository.getAllArchived,
                        categoryRepository.findAllNonSystem,
                        instrumentRepository.getAll,
                        mccCategoryRepository.findAll
                    ],
                    { concurrency: 'unbounded' }
                );

                const rows = yield* processTransactionsInBatches({
                    accounts: toMap([...deletedAccounts, ...accounts]),
                    categories: toMap(categories),
                    instruments: toMap(instruments),
                    mccCategories: toMap(mccCategories)
                });

                return Papa.unparse(rows, { header: true, columns: csvColumns });
            })
        };
    })
}) {
    static readonly layer = Layer.effect(ExporterService, ExporterService.make).pipe(
        Layer.provide([
            AccountRepository.layer,
            CategoryRepository.layer,
            InstrumentRepository.layer,
            MccCategoryRepository.layer,
            TransactionRepository.layer
        ])
    );
}
