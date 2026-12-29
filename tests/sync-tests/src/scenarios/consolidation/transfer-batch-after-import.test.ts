import { makeTestDbLayer } from '@budgie-at/test-kit';
import {
    CategorySourceEnum,
    Db,
    ExternalSourceEnum,
    PRECISION,
    RuleActionTypeEnum,
    TransactionEntryTypeEnum,
    TransactionTypeEnum
} from '@budgie/contracts';
import { TransactionImportService } from '@budgie/ledger';
import { RuleEngineService } from '@budgie/rules';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { OPERATED_AT, testDb } from '../../harness';
import { startWith } from '../../harness/cloud/merge-devices';
import { queryRows } from '../../harness/cloud/share-harness';
import { seedTitleRule } from '../../harness/seed/seed-title-rule';

import type { DB, TransactionCreateInputInterface } from '@budgie/contracts';

const AMOUNTS = [11, 12, 13];
const TOTAL = 36 * PRECISION;

const importPayments = Effect.fnUntraced(
    function* (accountId: number) {
        const transactionImportService = yield* TransactionImportService;
        const ruleEngineService = yield* RuleEngineService;
        const statement = AMOUNTS.map((amount, index): TransactionCreateInputInterface => {
            const externalId = `payment-${amount}`;
            const entry = { accountId, categoryId: null, categorySource: CategorySourceEnum.USER, mccCategoryId: null, toIban: null };

            return {
                amount,
                comment: '',
                entries: [{ ...entry, amount, exchangeRate: 1, externalId, type: TransactionEntryTypeEnum.CREDIT }],
                exchangeRate: 1,
                externalId,
                externalSource: ExternalSourceEnum.MONOBANK,
                fromAccountId: accountId,
                operatedAt: new Date(OPERATED_AT.getTime() + index * 3_600_000),
                tagIds: [],
                title: 'Standing order',
                toAccountId: null,
                type: TransactionTypeEnum.EXPENSE,
                updatedBy: null
            };
        });
        const prepared = transactionImportService.prepareImportedInputs(statement, new Map());
        const ruled = yield* ruleEngineService.prepareCreateInputsForRules(prepared.transactionInputs);
        const { transactions } = yield* transactionImportService.bulkUpsertPreparedImported({
            ...prepared,
            transactionInputs: ruled.transactionInputs
        });

        return {
            applyRules: ruleEngineService
                .applyRulesToTransactions(
                    ruled.postCreateIndexes.map(index => transactions[index].id),
                    ruled.postCreateIndexes.map(index => ruled.transactionInputs[index])
                )
                .pipe(Effect.provideService(Db, testDb)),
            syncIds: transactions.map(({ syncId }) => syncId)
        };
    },
    effect => effect.pipe(Effect.provide([TransactionImportService.layer, RuleEngineService.layer]), Effect.provideService(Db, testDb))
);

const readTransfers = (database: DB) =>
    queryRows<{ readonly source: string; readonly target: string; readonly amount: number }>(
        database,
        `SELECT source.external_id AS source, target.external_id AS target, credit.amount
        FROM transactions transfer
        INNER JOIN accounts source ON source.id = transfer.from_account_id
        INNER JOIN accounts target ON target.id = transfer.to_account_id
        INNER JOIN transaction_entries credit ON
            credit.transaction_id = transfer.id AND credit.type = 'CREDIT' AND credit.account_id = source.id AND credit.original_transaction_id IS NULL
        INNER JOIN transaction_entries debit ON
            debit.transaction_id = transfer.id AND debit.type = 'DEBIT' AND debit.account_id = target.id AND debit.original_transaction_id IS NULL
            AND debit.amount = credit.amount
        WHERE transfer.type = 'TRANSFER' AND transfer.deleted_at IS NULL AND transfer.consolidation_parent_transaction_id IS NULL
        ORDER BY credit.amount`
    );

const transfers = AMOUNTS.map(amount => ({ source: 'mono-from', target: 'mono-to', amount: amount * PRECISION }));

describe('consolidation/transfer-batch-after-import', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('two devices', it => {
        it.effect('converts the imported payments of a statement, absorbs their income and sends the same ledger to the other device', () =>
            Effect.gen(function* () {
                const { phone, settle, settled, tablet } = yield* startWith(() => []);
                yield* seedTitleRule('Standing order', {
                    type: RuleActionTypeEnum.CONVERT_TO_TRANSFER,
                    categoryId: null,
                    accountId: yield* phone.accountId('mono-to')
                });
                const { applyRules, syncIds } = yield* importPayments(yield* phone.accountId());
                yield* settle;

                yield* applyRules;
                const { outbox } = yield* phone.state;
                const queued = outbox.filter(({ recordType }) => recordType === 'Transaction').map(({ syncId }) => syncId);

                expect(queued).toHaveLength(AMOUNTS.length);
                expect(new Set(queued)).toEqual(new Set(syncIds));
                expect(yield* readTransfers(testDb)).toEqual(transfers);

                yield* phone.bank('tx-income', { amount: 12 * PRECISION, mcc: '4829', seconds: 3_605 });
                yield* phone.consolidate;
                yield* settled({
                    balances: [-TOTAL, TOTAL],
                    links: ['payment-12 > TRANSFER_PAIR', 'tx-income > TRANSFER_PAIR'],
                    merges: ['TRANSFER_PAIR']
                });

                expect(yield* readTransfers(testDb)).toEqual(transfers);
                expect(yield* readTransfers(tablet.database)).toEqual(transfers);
            })
        );
    });
});
