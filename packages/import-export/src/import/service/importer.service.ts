import {
    AccountBalanceRepository,
    AccountRepository,
    AccountTypeEnum,
    CategoryCreateEntityInterface,
    CategoryRepository,
    CategorySourceEnum,
    DEFAULT_CATEGORY_ICON,
    Db,
    detectCsvNewline,
    ExternalSourceEnum,
    InstrumentEntityInterface,
    InstrumentRepository,
    LiabilityAccountCreateInputInterface,
    loadMccCategoryLookupMap,
    MccCategoryRepository,
    TransactionEntryCreateInputInterface,
    TransactionEntryRepository,
    TransactionRepository,
    SettingsRepository,
    TransactionTagsRepository,
    TransactionEntryTypeEnum,
    TransactionTypeEnum,
    UserIconNameEnum
} from '@budgie/contracts';
import { AccountBalanceIncrementalService, AccountService, CategoryService, TransactionService } from '@budgie/ledger';
import { isValid } from 'date-fns/isValid';
import { parse } from 'date-fns/parse';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Result from 'effect/Result';
import Papa from 'papaparse';

import { getErrorMessage, isDefined, isNotEmptyString, isPositiveNumber } from '@rnw-community/shared';

import { ImportRowError } from '../error/import-row.error';
import { inferCsvDecimalSeparator } from '../utils/infer-csv-decimal-separator.util';
import { parseCsvAmount } from '../utils/parse-csv-amount.util';

import type { CreateEntriesParamsInterface } from '../interface/create-entries-params.interface';
import type { CsvImportResultInterface } from '../interface/csv-import-result.interface';
import type { EntryParamsInterface } from '../interface/entry-params.interface';
import type { ImporterColumnMapInterface } from '../interface/importer-column-map.interface';
import type { ImporterLookupInterface } from '../interface/importer-lookup.interface';
import type { ImporterRowInterface } from '../interface/importer-row.interface';
import type { NormalizedRowType } from '../type/normalized-row.type';
import type { TransactionCreateInputInterface } from '@budgie/contracts';

export class ImporterService extends Context.Service<ImporterService>()('@budgie/import-export/ImporterService', {
    make: Effect.gen(function* () {
        const accountRepository = yield* AccountRepository;
        const categoryRepository = yield* CategoryRepository;
        const transactionTagsRepository = yield* TransactionTagsRepository;
        const transactionEntryRepository = yield* TransactionEntryRepository;
        const transactionRepository = yield* TransactionRepository;
        const accountBalanceRepository = yield* AccountBalanceRepository;
        const instrumentRepository = yield* InstrumentRepository;
        const accountService = yield* AccountService;
        const categoryService = yield* CategoryService;
        const transactionService = yield* TransactionService;
        const accountBalanceIncrementalService = yield* AccountBalanceIncrementalService;
        const mccCategoryRepository = yield* MccCategoryRepository;
        const settingsRepository = yield* SettingsRepository;

        const getAccountKey = (name: string, currency: string): string => `${name.toLowerCase()} ${currency}`;

        const parseDate = (dateString: string): Date => {
            const primaryFormat = parse(dateString, 'MM/dd/yyyy HH:mm:ss', new Date());
            if (isValid(primaryFormat)) {
                return primaryFormat;
            }

            return parse(dateString, 'yyyy-MM-dd', new Date());
        };

        const createAccountInput = (title: string, instrumentId: number): LiabilityAccountCreateInputInterface => ({
            title,
            currentBalance: 0,
            includeInNetWorth: true,
            type: AccountTypeEnum.BANK,
            icon: UserIconNameEnum.Home,
            instrumentId
        });

        const determineTransactionType = (amount: number, fromInstrument: InstrumentEntityInterface | null): TransactionTypeEnum => {
            if (isDefined(fromInstrument)) {
                return TransactionTypeEnum.TRANSFER;
            }

            if (amount > 0) {
                return TransactionTypeEnum.INCOME;
            }

            return TransactionTypeEnum.EXPENSE;
        };

        const createEntries = ({
            type,
            categoryId,
            categorySource,
            source,
            dest,
            externalId,
            mccCategoryId
        }: CreateEntriesParamsInterface): TransactionEntryCreateInputInterface[] => {
            const entryExternalId = externalId ?? null;

            if (type === TransactionTypeEnum.INCOME || type === TransactionTypeEnum.EXPENSE) {
                return [
                    {
                        type: type === TransactionTypeEnum.INCOME ? TransactionEntryTypeEnum.DEBIT : TransactionEntryTypeEnum.CREDIT,
                        amount: Math.abs(source.amount),
                        accountId: source.account.id,
                        categoryId,
                        categorySource,
                        mccCategoryId,
                        externalId: entryExternalId
                    }
                ];
            } else if (type === TransactionTypeEnum.TRANSFER && isDefined(dest)) {
                return [
                    {
                        type: TransactionEntryTypeEnum.DEBIT,
                        amount: Math.abs(source.amount),
                        accountId: source.account.id,
                        categoryId,
                        categorySource,
                        mccCategoryId: null,
                        externalId: entryExternalId
                    },
                    {
                        type: TransactionEntryTypeEnum.CREDIT,
                        amount: Math.abs(dest.amount),
                        accountId: dest.account.id,
                        categoryId,
                        categorySource,
                        mccCategoryId: null,
                        externalId: entryExternalId
                    }
                ];
            }

            return [];
        };

        const buildTransaction = (normalizedRow: NormalizedRowType, parsedRow: ImporterRowInterface): TransactionCreateInputInterface => {
            const {
                toAccount,
                fromAccount,
                categoryId,
                categorySource,
                mccCategoryId,
                operatedAt,
                toAmount,
                fromInstrument,
                toInstrument,
                fromAmount
            } = parsedRow;

            const type = determineTransactionType(toAmount, fromInstrument);

            const source: EntryParamsInterface = {
                account: isDefined(fromAccount) ? fromAccount : toAccount,
                instrument: isDefined(fromInstrument) ? fromInstrument : toInstrument,
                amount: isDefined(fromAmount) ? fromAmount : toAmount
            };

            const dest: EntryParamsInterface | null = isDefined(fromAccount)
                ? {
                      account: toAccount,
                      instrument: toInstrument,
                      amount: toAmount
                  }
                : null;

            return {
                type,
                operatedAt,
                exchangeRate: isDefined(dest) ? dest.amount / source.amount : 1,
                amount: type === TransactionTypeEnum.TRANSFER ? Math.abs(dest?.amount ?? source.amount) : source.amount,
                externalId: normalizedRow.externalId,
                title: '',
                updatedBy: null,
                externalSource: ExternalSourceEnum.CSV,
                comment: normalizedRow.comment,
                toAccountId: source.account.id,
                fromAccountId: dest?.account.id ?? null,
                tagIds: [],
                entries: createEntries({
                    type,
                    categoryId,
                    categorySource,
                    mccCategoryId,
                    source,
                    dest,
                    externalId: normalizedRow.externalId
                })
            };
        };

        const normalizeRow = (row: Record<string, string>, columnMap: ImporterColumnMapInterface): NormalizedRowType => {
            const getValue = (key: string): string => row[key] ?? '';

            return {
                externalId: getValue(columnMap.externalId).trim(),
                toAccount: getValue(columnMap.toAccount).trim(),
                fromAccount: getValue(columnMap.fromAccount).trim(),
                category: getValue(columnMap.category).toLowerCase().trim(),
                operatedAt: getValue(columnMap.operatedAt).toLowerCase().trim(),
                comment: getValue(columnMap.comment).trim(),
                toAmount: getValue(columnMap.toAmount).trim(),
                fromCurrency: getValue(columnMap.fromCurrency).toUpperCase().trim(),
                fromAmount: getValue(columnMap.fromAmount).trim(),
                toCurrency: getValue(columnMap.toCurrency).toUpperCase().trim(),
                mcc: getValue(columnMap.mcc).trim()
            } satisfies NormalizedRowType;
        };

        const parseRow = (
            normalizedRow: NormalizedRowType,
            lookup: ImporterLookupInterface,
            decimalSeparators: readonly ('.' | ',' | null)[]
        ): Result.Result<ImporterRowInterface, string> => {
            const toAccount = lookup.accountsMap[getAccountKey(normalizedRow.toAccount, normalizedRow.toCurrency)];
            const toAmount = parseCsvAmount(normalizedRow.toAmount, decimalSeparators[0]);
            const toInstrument = lookup.instrumentsMap[normalizedRow.toCurrency];
            const explicitCategory = lookup.categoriesMap[normalizedRow.category];
            const operatedAt = parseDate(normalizedRow.operatedAt);
            const fromAccount = lookup.accountsMap[getAccountKey(normalizedRow.fromAccount, normalizedRow.fromCurrency)];
            const fromInstrument = isDefined(fromAccount) ? lookup.instrumentsMap[normalizedRow.fromCurrency] : null;
            const fromAmount = isDefined(fromAccount) ? parseCsvAmount(normalizedRow.fromAmount, decimalSeparators[1]) : null;

            if (!isDefined(toAccount)) {
                return Result.fail(`To Account ${normalizedRow.toAccount} not found`);
            }
            if (!isDefined(operatedAt) || Number.isNaN(operatedAt.getTime())) {
                return Result.fail(`Date "${normalizedRow.operatedAt}" is invalid`);
            }
            if (Result.isFailure(toAmount)) {
                return Result.fail(`To Amount "${normalizedRow.toAmount}" is invalid`);
            }
            if (!isDefined(toInstrument)) {
                return Result.fail(`Currency ${normalizedRow.toCurrency} not found`);
            }
            if (isDefined(fromAmount) && Result.isFailure(fromAmount)) {
                return Result.fail(`From Amount "${normalizedRow.fromAmount}" is invalid`);
            }

            const mccLookup = isNotEmptyString(normalizedRow.mcc) ? (lookup.mccCategoryLookupMap.get(normalizedRow.mcc) ?? null) : null;
            const mccCategoryId = mccLookup?.id ?? null;
            const useMccDefault = !isDefined(explicitCategory) && isDefined(mccLookup) && isPositiveNumber(mccLookup.defaultCategoryId);
            const categoryId = useMccDefault ? mccLookup.defaultCategoryId : (explicitCategory?.id ?? null);
            const categorySource = useMccDefault ? CategorySourceEnum.MCC_DEFAULT : CategorySourceEnum.USER;

            return Result.succeed({
                toAccount,
                fromAccount,
                categoryId,
                categorySource,
                mccCategoryId,
                operatedAt,
                toAmount: toAmount.success,
                fromInstrument,
                toInstrument,
                fromAmount: isDefined(fromAmount) ? fromAmount.success : null
            });
        };

        const toRowError = (reason: string, row: Record<string, string>): ImportRowError =>
            ImportRowError.make({ reason, rowColumns: Object.keys(row).join(',') });

        const parseCsv = Effect.fnUntraced(function* (csvText: string) {
            const { data, errors, meta } = yield* Effect.try({
                try: () =>
                    Papa.parse<Record<string, string>>(csvText, {
                        header: true,
                        skipEmptyLines: true,
                        newline: detectCsvNewline(csvText)
                    }),
                catch: error => ImportRowError.make({ reason: getErrorMessage(error), rowColumns: '' })
            });
            const structuralError = errors.find(error => error.type !== 'FieldMismatch' && error.code !== 'InvalidQuotes');

            if (isDefined(structuralError)) {
                return yield* ImportRowError.make({ reason: structuralError.message, rowColumns: (meta.fields ?? []).join(',') });
            }

            return data;
        });

        const initializeInstruments = Effect.fn('ImporterService.initializeInstruments')(function* () {
            const instruments = yield* instrumentRepository.getAll;

            return instruments.reduce<Record<string, InstrumentEntityInterface>>((acc, instrument) => {
                acc[instrument.code] = instrument;

                return acc;
            }, {});
        });

        const collectEntities = Effect.fnUntraced(function* (
            rows: Record<string, string>[],
            normalizedRows: readonly NormalizedRowType[],
            instrumentsMap: Record<string, InstrumentEntityInterface>
        ) {
            const accountInputs = new Map<string, LiabilityAccountCreateInputInterface>();
            const categoryInputs = new Map<string, CategoryCreateEntityInterface>();

            for (let index = 0; index < normalizedRows.length; index += 1) {
                const normalizedRow = normalizedRows[index];

                if (isNotEmptyString(normalizedRow.fromAccount) && !isNotEmptyString(normalizedRow.fromCurrency)) {
                    return yield* toRowError(`Row ${index + 2} has a source account without a source currency`, rows[index]);
                }

                const accounts = [
                    [normalizedRow.toAccount, normalizedRow.toCurrency],
                    [normalizedRow.fromAccount, normalizedRow.fromCurrency]
                ] as const;

                for (const [name, currency] of accounts) {
                    if (isNotEmptyString(currency)) {
                        const instrument = instrumentsMap[currency];

                        if (!isDefined(instrument)) {
                            return yield* toRowError(`Currency ${currency} not found`, rows[index]);
                        }

                        const accountKey = getAccountKey(name, currency);

                        if (!accountInputs.has(accountKey)) {
                            accountInputs.set(accountKey, createAccountInput(isNotEmptyString(name) ? name : currency, instrument.id));
                        }
                    }
                }

                if (isNotEmptyString(normalizedRow.category)) {
                    categoryInputs.set(normalizedRow.category, { title: normalizedRow.category, icon: DEFAULT_CATEGORY_ICON });
                }
            }

            return { accountInputs, categoryInputs };
        });

        const importRows = Effect.fn('ImporterService.importRows')(
            function* (
                rows: Record<string, string>[],
                columnMap: ImporterColumnMapInterface,
                instrumentsMap: Record<string, InstrumentEntityInterface>
            ) {
                const normalizedRows = rows.map(row => normalizeRow(row, columnMap));
                const { accountInputs, categoryInputs } = yield* collectEntities(rows, normalizedRows, instrumentsMap);

                yield* settingsRepository.update({ defaultAccountId: null });
                yield* Effect.all(
                    [
                        accountBalanceRepository.truncateOwn,
                        accountRepository.truncateOwn,
                        categoryRepository.truncateOwnCustom,
                        transactionTagsRepository.truncateOwn,
                        transactionEntryRepository.truncateOwn,
                        transactionRepository.truncateOwn
                    ],
                    { discard: true }
                );

                const accounts = yield* accountService.bulkCreate([...accountInputs.values()]);
                const lookup: ImporterLookupInterface = {
                    instrumentsMap,
                    mccCategoryLookupMap: yield* loadMccCategoryLookupMap(mccCategoryRepository, settingsRepository),
                    accountsMap: Object.fromEntries([...accountInputs.keys()].map((accountKey, index) => [accountKey, accounts[index]])),
                    categoriesMap: yield* categoryService.bulkCreate([...categoryInputs.values()])
                };
                const decimalSeparators = [
                    inferCsvDecimalSeparator(normalizedRows.map(normalizedRow => normalizedRow.toAmount)),
                    inferCsvDecimalSeparator(normalizedRows.map(normalizedRow => normalizedRow.fromAmount))
                ];
                const results = normalizedRows.map((normalizedRow, index) =>
                    Result.mapError(
                        Result.map(parseRow(normalizedRow, lookup, decimalSeparators), parsedRow =>
                            buildTransaction(normalizedRow, parsedRow)
                        ),
                        reason => toRowError(reason, rows[index])
                    )
                );
                const transactions = results.filter(Result.isSuccess).map(result => result.success);
                const createdTransactions = yield* transactionService.bulkCreate(transactions);

                yield* accountBalanceIncrementalService.updateAllBalances(true);

                return {
                    transactionIds: createdTransactions.map(transaction => transaction.id),
                    transactions,
                    rowErrors: results.filter(Result.isFailure).map(result => result.failure)
                } satisfies CsvImportResultInterface;
            },
            effect => Db.transaction(effect)
        );

        return {
            replaceAll: Effect.fn('ImporterService.replaceAll')(function* (columnMap: ImporterColumnMapInterface, csvText: string) {
                const rows = yield* parseCsv(csvText);
                const instrumentsMap = yield* initializeInstruments();
                const result = yield* importRows(rows, columnMap, instrumentsMap);

                yield* Effect.forEach(
                    result.rowErrors,
                    rowError => Effect.logError('row:process-error', { errorMessage: rowError.message, rowColumns: rowError.rowColumns }),
                    { discard: true }
                );

                return result;
            })
        };
    })
}) {
    static readonly layer = Layer.effect(ImporterService, ImporterService.make).pipe(
        Layer.provide([
            AccountRepository.layer,
            CategoryRepository.layer,
            TransactionTagsRepository.layer,
            TransactionEntryRepository.layer,
            TransactionRepository.layer,
            AccountBalanceRepository.layer,
            InstrumentRepository.layer,
            MccCategoryRepository.layer,
            SettingsRepository.layer,
            AccountService.layer,
            CategoryService.layer,
            TransactionService.layer,
            AccountBalanceIncrementalService.layer
        ])
    );
}
