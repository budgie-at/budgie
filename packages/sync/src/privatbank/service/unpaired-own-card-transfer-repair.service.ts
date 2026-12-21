import {
    AccountTypeEnum,
    BANK_FEE_CATEGORY_ID,
    CategorySourceEnum,
    Db,
    ExternalSourceEnum,
    PRECISION,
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

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { PRIVATBANK_OWN_CARD_TITLE_PHRASES } from '../constant/privatbank-own-card-title-phrases.constant';

import type { UnpairedOwnCardSupersededAmountsInterface } from '../interface/unpaired-own-card-superseded-amounts.interface';
import type { UnpairedOwnCardTransferCandidateInterface } from '../interface/unpaired-own-card-transfer-candidate.interface';

export class UnpairedOwnCardTransferRepairService extends Context.Service<UnpairedOwnCardTransferRepairService>()(
    '@budgie/sync/UnpairedOwnCardTransferRepairService',
    {
        make: Effect.gen(function* () {
            const transactionTransferService = yield* TransactionTransferService;
            const counterpartAmountTolerance = 500 * PRECISION;

            const buildCounterpartAmountPredicate = (counterpartAmountColumn: string) => sql`
                    (
                        (
                            transactions.type = ${TransactionTypeEnum.INCOME}
                            AND ${sql.raw(counterpartAmountColumn)} BETWEEN transaction_entries.amount AND transaction_entries.amount + ${counterpartAmountTolerance}
                        )
                        OR (
                            transactions.type = ${TransactionTypeEnum.EXPENSE}
                            AND ${sql.raw(counterpartAmountColumn)} BETWEEN transaction_entries.amount - ${counterpartAmountTolerance} AND transaction_entries.amount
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

            const buildSupersededMatchPredicate = (alias: string, isDeletable: boolean) => {
                const counterpart = sql.raw(alias);

                return sql`
                    ${counterpart}.deleted_at IS NOT NULL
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

            const buildSupersededSource = (transactionAlias: string, entryAlias: string, isDeletable: boolean) => {
                const transactionTable = sql.raw(transactionAlias);
                const entryTable = sql.raw(entryAlias);

                return sql`
                    FROM transactions ${transactionTable}
                    INNER JOIN transaction_entries ${entryTable} ON
                        ${entryTable}.transaction_id = ${transactionTable}.id
                        AND ${entryTable}.deleted_at IS NOT NULL
                        AND ${entryTable}.original_transaction_id IS NULL
                        AND ${entryTable}.kind = ${TransactionEntryKindEnum.PRIMARY}
                        AND ${entryTable}.type = CASE WHEN transactions.type = ${TransactionTypeEnum.INCOME} THEN ${TransactionEntryTypeEnum.CREDIT} ELSE ${TransactionEntryTypeEnum.DEBIT} END
                    WHERE ${buildSupersededMatchPredicate(transactionAlias, isDeletable)}
                        AND ${buildCounterpartAmountPredicate(`${entryAlias}.amount`)}
                `;
            };

            const buildCandidatesSql = (transactionId: number | null) => sql`
                SELECT
                    transactions.id AS transactionId,
                    transactions.type AS transactionType,
                    transaction_entries.amount AS transactionAmount,
                    counterpart_account.id AS counterpartAccountId,
                    (
                        SELECT superseded_candidate.id FROM (
                            SELECT
                                superseded_tx.id AS id,
                                ABS(superseded_tx.operated_at - transactions.operated_at) AS distance
                            ${buildSupersededSource('superseded_tx', 'superseded_entry', true)}
                                AND ${buildNotRejectedPairCondition(sql`superseded_tx.sync_id`, sql`transactions.sync_id`)}
                        ) superseded_candidate
                        ORDER BY superseded_candidate.distance
                        LIMIT 1
                    ) AS supersededTransactionId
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
                        NOT EXISTS (SELECT 1 ${buildSupersededSource('qualifying_tx', 'qualifying_entry', false)})
                        OR EXISTS (
                            SELECT 1 ${buildSupersededSource('allowed_tx', 'allowed_entry', true)}
                                AND ${buildNotRejectedPairCondition(sql`allowed_tx.sync_id`, sql`transactions.sync_id`)}
                        )
                    )
                    AND NOT EXISTS (
                        SELECT 1 FROM transactions counterpart_tx
                        INNER JOIN transaction_entries counterpart_entry ON
                            counterpart_entry.transaction_id = counterpart_tx.id
                            AND counterpart_entry.deleted_at IS NULL
                            AND counterpart_entry.original_transaction_id IS NULL
                            AND counterpart_entry.kind = ${TransactionEntryKindEnum.PRIMARY}
                        WHERE counterpart_tx.deleted_at IS NULL
                            AND counterpart_tx.id != transactions.id
                            AND (
                                (transactions.type = ${TransactionTypeEnum.INCOME} AND counterpart_tx.type = ${TransactionTypeEnum.EXPENSE} AND counterpart_tx.from_account_id = counterpart_account.id)
                                OR (transactions.type = ${TransactionTypeEnum.EXPENSE} AND counterpart_tx.type = ${TransactionTypeEnum.INCOME} AND counterpart_tx.to_account_id = counterpart_account.id)
                            )
                            AND ABS(counterpart_tx.operated_at - transactions.operated_at) <= ${TRANSFER_PAIR_TIME_WINDOW_SECONDS}
                            AND ${buildCounterpartAmountPredicate('counterpart_entry.amount')}
                    )
                ORDER BY transactions.operated_at, transactions.id
            `;

            const findCandidates = (transactionId: number | null) => {
                const candidatesQuery = new SQLiteDialect().sqlToQuery(buildCandidatesSql(transactionId));

                return Db.unsafeRead<UnpairedOwnCardTransferCandidateInterface>(candidatesQuery.sql, candidatesQuery.params);
            };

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
                    feeEntries: []
                };

                if (!isDefined(candidate.supersededTransactionId)) {
                    return params;
                }

                const { feeAmount, legAmount } = yield* findSupersededAmounts(candidate.supersededTransactionId);

                if (candidate.transactionType === TransactionTypeEnum.EXPENSE) {
                    return {
                        ...params,
                        ...(isPositiveNumber(legAmount) &&
                            legAmount < candidate.transactionAmount && { customExchangeRate: candidate.transactionAmount / legAmount })
                    };
                }

                const senderFee = legAmount + feeAmount - candidate.transactionAmount;

                return {
                    ...params,
                    ...(isPositiveNumber(senderFee) && {
                        feeEntries: [
                            {
                                type: TransactionEntryTypeEnum.FEE,
                                kind: TransactionEntryKindEnum.PRIMARY,
                                amount: convertFromMicroUnits(senderFee),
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
                function* (transactionId: number) {
                    const [candidate] = yield* findCandidates(transactionId);

                    if (!isDefined(candidate)) {
                        return false;
                    }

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
                    return (yield* findCandidates(null)).length;
                }),
                repair: Effect.fn('UnpairedOwnCardTransferRepairService.repair')(function* () {
                    const candidates = yield* findCandidates(null);
                    const outcomes = yield* Effect.forEach(candidates, candidate => repairCandidate(candidate.transactionId));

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
