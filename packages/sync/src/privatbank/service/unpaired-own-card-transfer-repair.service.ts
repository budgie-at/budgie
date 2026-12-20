import {
    AccountTypeEnum,
    Db,
    ExternalSourceEnum,
    PRECISION,
    TRANSFER_PAIR_TIME_WINDOW_SECONDS,
    TransactionEntityTable,
    TransactionEntryKindEnum,
    TransactionEntryTypeEnum,
    TransactionRepository,
    TransactionTypeEnum,
    buildNotRejectedPairCondition,
    transactionFilters
} from '@budgie/contracts';
import { TransactionTransferService } from '@budgie/ledger';
import { and, isNull, sql } from 'drizzle-orm';
import { SQLiteDialect } from 'drizzle-orm/sqlite-core';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined } from '@rnw-community/shared';

import { PRIVATBANK_OWN_CARD_TITLE_PHRASES } from '../constant/privatbank-own-card-title-phrases.constant';

import type { UnpairedOwnCardTransferCandidateInterface } from '../interface/unpaired-own-card-transfer-candidate.interface';

export class UnpairedOwnCardTransferRepairService extends Context.Service<UnpairedOwnCardTransferRepairService>()(
    '@budgie/sync/UnpairedOwnCardTransferRepairService',
    {
        make: Effect.gen(function* () {
            const transactionRepository = yield* TransactionRepository;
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

            const buildCardMaskPredicate = (accountAlias: string): string => String.raw`
                    (
                        ${accountAlias}.external_id IS NOT NULL
                        AND SUBSTR(${accountAlias}.external_id, -4) = SUBSTR(transactions.title, INSTR(transactions.title, '*') + 1, 4)
                    )
                    OR (
                        ${accountAlias}.external_id IS NULL
                        AND ${accountAlias}.iban IS NOT NULL
                        AND SUBSTR(${accountAlias}.iban, -4) = SUBSTR(transactions.title, INSTR(transactions.title, '*') + 1, 4)
                    )
                `;

            const ownCardTitlePredicate = PRIVATBANK_OWN_CARD_TITLE_PHRASES.map(phrase => `transactions.title LIKE '%${phrase}%'`).join(
                ' OR '
            );

            const buildSupersededMatchPredicate = (alias: string, isDeletable: boolean) => {
                const counterpart = sql.raw(alias);

                return sql`
                    ${counterpart}.deleted_at IS NOT NULL
                    ${isDeletable ? sql`AND ${counterpart}.updated_by IS NULL` : sql``}
                    AND ${counterpart}.id != transactions.id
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
                    WHERE ${buildSupersededMatchPredicate(transactionAlias, isDeletable)}
                        AND ${buildCounterpartAmountPredicate(`${entryAlias}.amount`)}
                `;
            };

            const candidatesSql = sql`
                SELECT
                    transactions.id AS transactionId,
                    transactions.type AS transactionType,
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
                    AND transactions.external_source = ${ExternalSourceEnum.PRIVATBANK}
                    AND transactions.type IN (${TransactionTypeEnum.INCOME}, ${TransactionTypeEnum.EXPENSE})
                    AND (transactions.from_account_id IS NULL OR transactions.to_account_id IS NULL)
                    AND INSTR(transactions.title, '*') > 0
                    AND (${sql.raw(ownCardTitlePredicate)})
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
                            SELECT 1 ${buildSupersededSource('allowed_tx', 'allowed_entry', false)}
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
            `;

            const candidatesQuery = new SQLiteDialect().sqlToQuery(candidatesSql);

            const findCandidates = () =>
                Db.unsafeRead<UnpairedOwnCardTransferCandidateInterface>(candidatesQuery.sql, candidatesQuery.params);

            const convertCandidate = Effect.fnUntraced(function* (candidate: UnpairedOwnCardTransferCandidateInterface) {
                const params = {
                    id: candidate.transactionId,
                    accountId: candidate.counterpartAccountId,
                    customExchangeRate: 1,
                    feeEntries: []
                };

                if (candidate.transactionType === TransactionTypeEnum.INCOME) {
                    yield* transactionTransferService.convertIncomeToTransfer(params);
                } else {
                    yield* transactionTransferService.convertExpenseToTransfer(params);
                }

                if (isDefined(candidate.supersededTransactionId)) {
                    yield* transactionRepository.deleteById(candidate.supersededTransactionId);
                }
            });

            return {
                countCandidates: Effect.fn('UnpairedOwnCardTransferRepairService.countCandidates')(function* () {
                    return (yield* findCandidates()).length;
                }),
                repair: Effect.fn('UnpairedOwnCardTransferRepairService.repair')(function* () {
                    const candidates = yield* findCandidates();

                    for (const candidate of candidates) {
                        yield* convertCandidate(candidate);
                    }

                    return candidates.length;
                })
            };
        })
    }
) {
    static readonly layer = Layer.effect(UnpairedOwnCardTransferRepairService, UnpairedOwnCardTransferRepairService.make).pipe(
        Layer.provide([TransactionRepository.layer, TransactionTransferService.layer])
    );
}
