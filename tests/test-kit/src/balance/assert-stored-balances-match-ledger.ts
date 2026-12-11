import { AccountBalanceRepository, AccountRepository, AccountTypeEnum, Db } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';

import type { DB } from '@budgie/contracts';

const repositoriesContext = Layer.mergeAll(AccountRepository.layer, AccountBalanceRepository.layer).pipe(
    Layer.build,
    Effect.scoped,
    Effect.runSync
);

export const assertStoredBalancesMatchLedger = (database: DB) =>
    Effect.gen(function* () {
        if (isEmptyArray(yield* database.$client.unsafe('SELECT 1 FROM accounts LIMIT 1').pipe(Effect.orDie))) {
            return;
        }

        const mismatches = yield* Effect.gen(function* () {
            const accountRepository = yield* AccountRepository;
            const accountBalanceRepository = yield* AccountBalanceRepository;
            const accounts = yield* accountRepository.getAllActiveAccountsExceptBankAuthoritative;

            if (isEmptyArray(accounts)) {
                return [];
            }

            const accountIds = accounts.map(({ id }) => id);
            const debtLedgerBalances = yield* accountBalanceRepository.getDebtLedgerBalances(
                accounts.filter(({ type }) => type === AccountTypeEnum.DEBT)
            );
            const entryLedgerBalances = yield* accountBalanceRepository.getLedgerBalances(accountIds);
            const ledgerBalances = new Map([...entryLedgerBalances, ...debtLedgerBalances]);
            const storedBalances = yield* accountBalanceRepository.getByAccountIds(accountIds);

            return storedBalances
                .filter(({ accountId, amount }) => amount !== (ledgerBalances.get(accountId) ?? 0))
                .map(({ accountId, amount }) => `account=${accountId} stored=${amount} ledger=${ledgerBalances.get(accountId) ?? 0}`);
        }).pipe(Effect.provide(Context.add(repositoriesContext, Db, database)));

        if (isNotEmptyArray(mismatches)) {
            return yield* Effect.die(new Error(`Stored balances drifted from the ledger: ${mismatches.join('; ')}`));
        }
    });
