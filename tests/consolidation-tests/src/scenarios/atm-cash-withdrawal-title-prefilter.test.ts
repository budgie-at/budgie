import { makeTestDatabase } from '@budgie-at/test-kit';
import { ConsolidationCoordinatorService, isLikelyAtmCashWithdrawalTitle } from '@budgie/consolidation';
import { ATM_CASH_WITHDRAWAL_TITLE_PREFIXES, AccountTypeEnum, Db, PRECISION } from '@budgie/contracts';
import { expect, layer } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { testDb, testQueryService, testSeedService, TestLayer } from '../harness/test-context';

const WITHDRAWAL_AMOUNT = 100 * PRECISION;
const OPERATED_AT = new Date(Date.now() - 24 * 60 * 60 * 1000);

const seedExpense = Effect.fnUntraced(function* (accountId: number, title: string, mcc: string | null) {
    const expense = yield* testSeedService.bankPairExpense(
        { externalId: title, operatedAt: OPERATED_AT },
        { accountId, amount: WITHDRAWAL_AMOUNT, ...(isDefined(mcc) && { mccCategoryId: (yield* testQueryService.findMccByCode(mcc)).id }) }
    );
    const { id } = yield* testSeedService.updateTransaction(expense.id, { title });

    return { transactionId: id, transactionTitle: title };
});

layer(TestLayer)('consolidation/atm-cash-withdrawal-title-prefilter', it => {
    it.effect('checks only likely withdrawals and recognises every title prefix in every casing', () =>
        Effect.gen(function* () {
            const consolidationCoordinatorService = yield* ConsolidationCoordinatorService;
            const account = yield* testSeedService.account({ title: 'Bank', type: AccountTypeEnum.BANK_SYNC });

            yield* testSeedService.account({ title: 'Cash', type: AccountTypeEnum.CASH });

            const titles = Object.values(ATM_CASH_WITHDRAWAL_TITLE_PREFIXES)
                .flat()
                .flatMap(prefix => [prefix, prefix.toUpperCase(), `${prefix.charAt(0).toUpperCase()}${prefix.slice(1)}`])
                .map((prefix, index) => `${prefix} ${index}`);
            const withdrawals = yield* Effect.forEach(titles, title => seedExpense(account.id, title, null));
            const mccWithdrawal = yield* seedExpense(account.id, 'Coffee by terminal', '6011');
            const purchases = yield* Effect.forEach(['Coffee', 'Atmosphere bar', 'Cajeros'], title => seedExpense(account.id, title, null));
            const statements: string[] = [];
            const database = yield* makeTestDatabase(testDb.$client, queryText => statements.push(queryText));
            const transactions = [...withdrawals, mccWithdrawal, ...purchases];
            const found = yield* consolidationCoordinatorService
                .findAtmCashWithdrawalTransactionIds(
                    transactions.map(transaction => transaction.transactionId),
                    transactions
                        .filter(transaction => isLikelyAtmCashWithdrawalTitle(transaction.transactionTitle))
                        .map(transaction => transaction.transactionId)
                )
                .pipe(Effect.provideService(Db, database));
            const likelyIds = [...withdrawals, mccWithdrawal].map(transaction => transaction.transactionId);

            expect(new Set(found)).toEqual(new Set(likelyIds));
            expect(statements.filter(statement => statement.includes(`expense_tx.id IN (`))).toEqual([
                expect.stringContaining(`expense_tx.id IN (${likelyIds.join(',')})`)
            ]);
        })
    );
});
