import {
    TRANSFER_PAIR_SAME_BANK_HINTED_FEE_MAX_AMOUNT_DELTA,
    TRANSFER_PAIR_SAME_BANK_HINTED_FEE_MAX_AMOUNT_DELTA_RATIO
} from '@budgie/consolidation';
import {
    AccountTypeEnum,
    BANK_FEE_CATEGORY_ID,
    CategorySourceEnum,
    Db,
    ExternalSourceEnum,
    TRANSFER_PAIR_TIME_WINDOW_SECONDS,
    TransactionEntityTable,
    TransactionEntryKindEnum,
    TransactionEntryTypeEnum,
    TransactionTypeEnum,
    buildNotRejectedPairCondition,
    convertFromMicroUnits,
    transactionFilters
} from '@budgie/contracts';
import { TransactionTransferService } from '@budgie/ledger';
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { SQLiteDialect } from 'drizzle-orm/sqlite-core';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isPositiveNumber } from '@rnw-community/shared';

import { PRIVATBANK_OWN_CARD_TITLE_PHRASES } from '../constant/privatbank-own-card-title-phrases.constant';

import type { UnpairedOwnCardCounterpartOptionInterface } from '../interface/unpaired-own-card-counterpart-option.interface';
import type { UnpairedOwnCardSupersededAmountsInterface } from '../interface/unpaired-own-card-superseded-amounts.interface';
import type { UnpairedOwnCardTransferCandidateInterface } from '../interface/unpaired-own-card-transfer-candidate.interface';
import type { SQL } from 'drizzle-orm';

export class UnpairedOwnCardTransferRepairService extends Context.Service<UnpairedOwnCardTransferRepairService>()(
    '@budgie/sync/UnpairedOwnCardTransferRepairService',
    {
        make: Effect.gen(function* () {
            const transactionTransferService = yield* TransactionTransferService;

            const buildCounterpartAmountPredicate = (counterpartAmountColumn: string) => sql`
                    (
                        (
                            transactions.type = ${TransactionTypeEnum.INCOME}
                            AND ${sql.raw(counterpartAmountColumn)} >= transaction_entries.amount
                            AND ${sql.raw(counterpartAmountColumn)} - transaction_entries.amount <= MIN(${TRANSFER_PAIR_SAME_BANK_HINTED_FEE_MAX_AMOUNT_DELTA}, transaction_entries.amount * ${TRANSFER_PAIR_SAME_BANK_HINTED_FEE_MAX_AMOUNT_DELTA_RATIO})
                        )
                        OR (
                            transactions.type = ${TransactionTypeEnum.EXPENSE}
                            AND ${sql.raw(counterpartAmountColumn)} <= transaction_entries.amount
                            AND transaction_entries.amount - ${sql.raw(counterpartAmountColumn)} <= MIN(${TRANSFER_PAIR_SAME_BANK_HINTED_FEE_MAX_AMOUNT_DELTA}, ${sql.raw(counterpartAmountColumn)} * ${TRANSFER_PAIR_SAME_BANK_HINTED_FEE_MAX_AMOUNT_DELTA_RATIO})
                        )
                    )
                `;

            const buildCardMaskPredicate = (accountAlias: string, titleAlias: string = 'transactions'): string => String.raw`
                    (
                        ${accountAlias}.external_id IS NOT NULL
                        AND SUBSTR(${accountAlias}.external_id, -4) = SUBSTR(${titleAlias}.title, INSTR(${titleAlias}.title, '*') + 1, 4)
                    )
                    OR (
                        ${accountAlias}.external_id IS NULL
                        AND ${accountAlias}.iban IS NOT NULL
                        AND SUBSTR(${accountAlias}.iban, -4) = SUBSTR(${titleAlias}.title, INSTR(${titleAlias}.title, '*') + 1, 4)
                    )
                `;

            const buildOwnCardTitlePredicate = (titleAlias: string): string =>
                PRIVATBANK_OWN_CARD_TITLE_PHRASES.map(phrase => `${titleAlias}.title LIKE '%${phrase}%'`).join(' OR ');

            const buildCounterpartMatchPredicate = (alias: string, isArchived: boolean, isDeletable: boolean) => {
                const counterpart = sql.raw(alias);

                return sql`
                    ${counterpart}.deleted_at IS ${sql.raw(isArchived ? 'NOT NULL' : 'NULL')}
                    ${isDeletable ? sql`AND ${counterpart}.updated_by IS NULL` : sql``}
                    AND ${counterpart}.external_source = ${ExternalSourceEnum.PRIVATBANK}
                    AND ${counterpart}.id != transactions.id
                    AND counterpart_account.instrument_id = own_account.instrument_id
                    AND INSTR(${counterpart}.title, '*') > 0
                    AND (${sql.raw(buildOwnCardTitlePredicate(alias))})
                    AND (${sql.raw(buildCardMaskPredicate('own_account', alias))})
                    AND (
                        (transactions.type = ${TransactionTypeEnum.INCOME} AND ${counterpart}.type = ${TransactionTypeEnum.EXPENSE} AND ${counterpart}.from_account_id = counterpart_account.id)
                        OR (transactions.type = ${TransactionTypeEnum.EXPENSE} AND ${counterpart}.type = ${TransactionTypeEnum.INCOME} AND ${counterpart}.to_account_id = counterpart_account.id)
                    )
                    AND ABS(${counterpart}.operated_at - transactions.operated_at) <= ${TRANSFER_PAIR_TIME_WINDOW_SECONDS}
                `;
            };

            const buildCounterpartJoin = (transactionAlias: string, entryAlias: string, isArchived: boolean) => {
                const transactionTable = sql.raw(transactionAlias);
                const entryTable = sql.raw(entryAlias);

                return sql`
                    transactions ${transactionTable}
                    INNER JOIN transaction_entries ${entryTable} ON
                        ${entryTable}.transaction_id = ${transactionTable}.id
                        AND ${entryTable}.deleted_at IS ${sql.raw(isArchived ? 'NOT NULL' : 'NULL')}
                        AND ${entryTable}.original_transaction_id IS NULL
                        AND ${entryTable}.kind = ${TransactionEntryKindEnum.PRIMARY}
                        AND ${entryTable}.type = CASE WHEN transactions.type = ${TransactionTypeEnum.INCOME} THEN ${TransactionEntryTypeEnum.CREDIT} ELSE ${TransactionEntryTypeEnum.DEBIT} END
                `;
            };

            const buildCounterpartCondition = (
                transactionAlias: string,
                entryAlias: string,
                isArchived: boolean,
                isDeletable: boolean
            ) => sql`
                    ${buildCounterpartMatchPredicate(transactionAlias, isArchived, isDeletable)}
                    AND ${buildCounterpartAmountPredicate(`${entryAlias}.amount`)}
                `;

            const buildCounterpartSource = (transactionAlias: string, entryAlias: string, isArchived: boolean, isDeletable: boolean) => sql`
                    FROM ${buildCounterpartJoin(transactionAlias, entryAlias, isArchived)}
                    WHERE ${buildCounterpartCondition(transactionAlias, entryAlias, isArchived, isDeletable)}
                `;

            const buildSupersededCondition = (transactionAlias: string, entryAlias: string) => sql`
                    ${buildCounterpartCondition(transactionAlias, entryAlias, true, true)}
                    AND ${buildNotRejectedPairCondition(sql`${sql.raw(transactionAlias)}.sync_id`, sql`transactions.sync_id`)}
                `;

            const buildCandidatesSource = (transactionId: number | null, supersededJoin: SQL) => sql`
                FROM transactions
                INNER JOIN transaction_entries ON
                    transaction_entries.transaction_id = transactions.id
                    AND ${transactionFilters.buildPrimaryLedgerEntryCondition()}
                    AND transaction_entries.type = CASE WHEN transactions.type = ${TransactionTypeEnum.INCOME} THEN ${TransactionEntryTypeEnum.DEBIT} ELSE ${TransactionEntryTypeEnum.CREDIT} END
                INNER JOIN accounts own_account ON
                    own_account.id = CASE WHEN transactions.type = ${TransactionTypeEnum.INCOME} THEN transactions.to_account_id ELSE transactions.from_account_id END
                    AND own_account.deleted_at IS NULL
                    AND own_account.is_external = 0
                INNER JOIN accounts counterpart_account ON
                    counterpart_account.deleted_at IS NOT NULL
                    AND counterpart_account.is_external = 0
                    AND counterpart_account.type = ${AccountTypeEnum.BANK_SYNC}
                    AND counterpart_account.id != own_account.id
                    AND (${sql.raw(buildCardMaskPredicate('counterpart_account'))})
                ${supersededJoin}
                WHERE ${and(transactionFilters.buildVisibleTransactionCondition(), isNull(TransactionEntityTable.updatedBy))}
                    ${isDefined(transactionId) ? sql`AND transactions.id = ${transactionId}` : sql``}
                    AND transactions.external_source = ${ExternalSourceEnum.PRIVATBANK}
                    AND transactions.type IN (${TransactionTypeEnum.INCOME}, ${TransactionTypeEnum.EXPENSE})
                    AND (transactions.from_account_id IS NULL OR transactions.to_account_id IS NULL)
                    AND INSTR(transactions.title, '*') > 0
                    AND (${sql.raw(buildOwnCardTitlePredicate('transactions'))})
                    AND transaction_entries.amount > 0
                    AND (
                        SELECT COUNT(*) FROM accounts archived_account
                        WHERE archived_account.deleted_at IS NOT NULL
                            AND archived_account.is_external = 0
                            AND archived_account.id != own_account.id
                            AND archived_account.type = ${AccountTypeEnum.BANK_SYNC}
                            AND (${sql.raw(buildCardMaskPredicate('archived_account'))})
                    ) = 1
                    AND NOT EXISTS (
                        SELECT 1 FROM accounts live_account
                        WHERE live_account.deleted_at IS NULL
                            AND live_account.is_external = 0
                            AND live_account.id != own_account.id
                            AND live_account.type = ${AccountTypeEnum.BANK_SYNC}
                            AND (${sql.raw(buildCardMaskPredicate('live_account'))})
                    )
                    AND (
                        NOT EXISTS (SELECT 1 ${buildCounterpartSource('qualifying_tx', 'qualifying_entry', true, false)})
                        OR EXISTS (
                            SELECT 1 FROM ${buildCounterpartJoin('allowed_tx', 'allowed_entry', true)}
                            WHERE ${buildSupersededCondition('allowed_tx', 'allowed_entry')}
                        )
                    )
                    AND NOT EXISTS (SELECT 1 ${buildCounterpartSource('live_counterpart_tx', 'live_counterpart_entry', false, false)})
            `;

            const runQuery = <A extends object>(query: SQL) => {
                const compiled = new SQLiteDialect().sqlToQuery(query);

                return Db.unsafeRead<A>(compiled.sql, compiled.params);
            };

            const findCandidates = (transactionId: number | null) =>
                runQuery<Omit<UnpairedOwnCardTransferCandidateInterface, 'supersededTransactionId'>>(sql`
                    SELECT
                        transactions.id AS transactionId,
                        transactions.type AS transactionType,
                        transaction_entries.amount AS transactionAmount,
                        counterpart_account.id AS counterpartAccountId
                    ${buildCandidatesSource(transactionId, sql``)}
                    ORDER BY transactions.operated_at, transactions.id
                `);

            const findCounterpartOptions = (transactionId: number | null) =>
                runQuery<UnpairedOwnCardCounterpartOptionInterface>(sql`
                    SELECT
                        transactions.id AS transactionId,
                        superseded_tx.id AS supersededTransactionId
                    ${buildCandidatesSource(
                        transactionId,
                        sql`INNER JOIN ${buildCounterpartJoin('superseded_tx', 'superseded_entry', true)} AND ${buildSupersededCondition('superseded_tx', 'superseded_entry')}`
                    )}
                    ORDER BY
                        superseded_entry.amount = transaction_entries.amount DESC,
                        ABS(superseded_tx.operated_at - transactions.operated_at),
                        superseded_tx.sync_id,
                        transactions.sync_id
                `);

            const planRepairs = Effect.fnUntraced(function* () {
                const candidates = yield* findCandidates(null);
                const options = yield* findCounterpartOptions(null);
                const assignedCounterparts = new Map<number, number>();
                const consumedCounterparts = new Set<number>();

                for (const option of options) {
                    if (!assignedCounterparts.has(option.transactionId) && !consumedCounterparts.has(option.supersededTransactionId)) {
                        assignedCounterparts.set(option.transactionId, option.supersededTransactionId);
                        consumedCounterparts.add(option.supersededTransactionId);
                    }
                }

                const transactionsWithOptions = new Set(options.map(option => option.transactionId));

                return candidates
                    .filter(
                        candidate =>
                            assignedCounterparts.has(candidate.transactionId) || !transactionsWithOptions.has(candidate.transactionId)
                    )
                    .map(candidate => ({
                        ...candidate,
                        supersededTransactionId: assignedCounterparts.get(candidate.transactionId) ?? null
                    }));
            });

            const findSupersededAmounts = Effect.fnUntraced(function* (supersededTransactionId: number) {
                const [amounts] = yield* Db.unsafeRead<UnpairedOwnCardSupersededAmountsInterface>(
                    String.raw`SELECT
                        COALESCE(MAX(CASE WHEN type != ? THEN amount END), 0) AS legAmount,
                        COALESCE(SUM(CASE WHEN type = ? THEN amount END), 0) AS feeAmount
                    FROM transaction_entries
                    WHERE transaction_id = ? AND deleted_at IS NOT NULL AND original_transaction_id IS NULL AND kind = ?`,
                    [TransactionEntryTypeEnum.FEE, TransactionEntryTypeEnum.FEE, supersededTransactionId, TransactionEntryKindEnum.PRIMARY]
                );

                return amounts;
            });

            const buildConversionParams = Effect.fnUntraced(function* (candidate: UnpairedOwnCardTransferCandidateInterface) {
                const params = {
                    id: candidate.transactionId,
                    accountId: candidate.counterpartAccountId,
                    customExchangeRate: 1,
                    feeEntries: [],
                    carriedFeeEntries: []
                };

                if (!isDefined(candidate.supersededTransactionId)) {
                    return params;
                }

                const { feeAmount, legAmount } = yield* findSupersededAmounts(candidate.supersededTransactionId);
                const isExpense = candidate.transactionType === TransactionTypeEnum.EXPENSE;
                const carriedFee = isExpense ? feeAmount : legAmount + feeAmount - candidate.transactionAmount;
                const customExchangeRate =
                    isExpense && isPositiveNumber(legAmount) && legAmount < candidate.transactionAmount
                        ? candidate.transactionAmount / legAmount
                        : 1;

                return {
                    ...params,
                    customExchangeRate,
                    ...(isPositiveNumber(carriedFee) && {
                        carriedFeeEntries: [
                            {
                                accountId: candidate.counterpartAccountId,
                                type: TransactionEntryTypeEnum.FEE,
                                kind: TransactionEntryKindEnum.PRIMARY,
                                amount: convertFromMicroUnits(carriedFee),
                                categoryId: BANK_FEE_CATEGORY_ID,
                                categorySource: CategorySourceEnum.FEE,
                                mccCategoryId: null
                            }
                        ]
                    })
                };
            });

            const deleteSuperseded = Effect.fnUntraced(function* (supersededTransactionId: number) {
                const deleted = yield* Db.query(db =>
                    db
                        .delete(TransactionEntityTable)
                        .where(
                            and(
                                eq(TransactionEntityTable.id, supersededTransactionId),
                                isNotNull(TransactionEntityTable.deletedAt),
                                isNull(TransactionEntityTable.updatedBy)
                            )
                        )
                        .returning({ id: TransactionEntityTable.id })
                );

                if (deleted.length !== 1) {
                    return yield* Effect.die(new Error(`Superseded transaction ${supersededTransactionId} is no longer deletable`));
                }
            });

            const repairCandidate = Effect.fnUntraced(
                function* (planned: UnpairedOwnCardTransferCandidateInterface) {
                    const [current] = yield* findCandidates(planned.transactionId);
                    const optionIds = (yield* findCounterpartOptions(planned.transactionId)).map(option => option.supersededTransactionId);
                    const isPlannedCounterpartAvailable = isDefined(planned.supersededTransactionId)
                        ? optionIds.includes(planned.supersededTransactionId)
                        : isEmptyArray(optionIds);

                    if (!isDefined(current) || !isPlannedCounterpartAvailable) {
                        return false;
                    }

                    const candidate = { ...current, supersededTransactionId: planned.supersededTransactionId };
                    const params = yield* buildConversionParams(candidate);

                    if (candidate.transactionType === TransactionTypeEnum.INCOME) {
                        yield* transactionTransferService.convertIncomeToTransfer(params);
                    } else {
                        yield* transactionTransferService.convertExpenseToTransfer(params);
                    }

                    if (isDefined(candidate.supersededTransactionId)) {
                        yield* deleteSuperseded(candidate.supersededTransactionId);
                    }

                    return true;
                },
                effect => Db.transaction(effect)
            );

            return {
                countCandidates: Effect.fn('UnpairedOwnCardTransferRepairService.countCandidates')(function* () {
                    return (yield* planRepairs()).length;
                }),
                repair: Effect.fn('UnpairedOwnCardTransferRepairService.repair')(function* () {
                    const plannedRepairs = yield* planRepairs();
                    const outcomes = yield* Effect.forEach(plannedRepairs, repairCandidate);

                    return outcomes.filter(isRepaired => isRepaired).length;
                })
            };
        })
    }
) {
    static readonly layer = Layer.effect(UnpairedOwnCardTransferRepairService, UnpairedOwnCardTransferRepairService.make).pipe(
        Layer.provide([TransactionTransferService.layer])
    );
}
