import {
    AccountBalanceEntityTable,
    AccountBalanceRepository,
    AccountRepository,
    AccountTypeEnum,
    Db,
    SyncRepository
} from '@budgie/contracts';
import { millisecondsInSecond } from 'date-fns/constants';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';

import { DepositNegativeBalanceError } from '../error/deposit-negative-balance.error';

import { BalanceAdjustmentService } from './balance-adjustment.service';

import type { BalanceChangeInterface } from '../interface/balance-change.interface';
import type { AccountBalanceCreateEntityInterface, AccountEntityInterface, AccountLedgerBalanceSnapshotInterface } from '@budgie/contracts';

export class AccountBalanceIncrementalService extends Context.Service<AccountBalanceIncrementalService>()(
    '@budgie/ledger/AccountBalanceIncrementalService',
    {
        make: Effect.gen(function* () {
            const accountRepository = yield* AccountRepository;
            const accountBalanceRepository = yield* AccountBalanceRepository;
            const syncRepository = yield* SyncRepository;
            const balanceAdjustmentService = yield* BalanceAdjustmentService;

            const buildBalanceInput = (
                account: AccountEntityInterface,
                ledgerSnapshots: Map<number, AccountLedgerBalanceSnapshotInterface>,
                debtLedgerBalances: Map<number, number>
            ): AccountBalanceCreateEntityInterface => ({
                amount: debtLedgerBalances.get(account.id) ?? ledgerSnapshots.get(account.id)?.balance ?? 0,
                accountId: account.id
            });

            const getPreviousDepositBalances = Effect.fn('AccountBalanceIncrementalService.getPreviousDepositBalances')(function* (
                accounts: AccountEntityInterface[]
            ) {
                const depositAccountIds = accounts.filter(account => account.type === AccountTypeEnum.DEPOSIT).map(({ id }) => id);

                if (isEmptyArray(depositAccountIds)) {
                    return new Map<number, number>();
                }

                const balances = yield* accountBalanceRepository.getByAccountIds(depositAccountIds);
                const balancesMap = new Map(balances.map(({ accountId, amount }) => [accountId, amount]));

                return new Map(depositAccountIds.map(accountId => [accountId, balancesMap.get(accountId) ?? 0]));
            });

            const isDepositOverdraftWorsened = (previousBalance: number, balance: number): boolean =>
                balance < 0 && balance < previousBalance;

            const assertDepositBalancesNotWorsened = Effect.fn('AccountBalanceIncrementalService.assertDepositBalancesNotWorsened')(
                function* (balances: AccountBalanceCreateEntityInterface[], previousDepositBalances: Map<number, number>) {
                    for (const balance of balances) {
                        const previousBalance = previousDepositBalances.get(balance.accountId);
                        const shouldReject = isDefined(previousBalance) && isDepositOverdraftWorsened(previousBalance, balance.amount);

                        if (shouldReject) {
                            return yield* DepositNegativeBalanceError.make();
                        }
                    }
                }
            );

            const upsertLatestBalances = Effect.fn('AccountBalanceIncrementalService.upsertLatestBalances')(function* (
                accounts: AccountEntityInterface[],
                truncate: boolean,
                previousDepositBalances: Map<number, number>
            ) {
                if (isEmptyArray(accounts)) {
                    return;
                }

                if (truncate) {
                    yield* accountBalanceRepository.truncateExceptBankAuthoritative;
                }

                const accountIds = accounts.map(({ id }) => id);
                yield* balanceAdjustmentService.rebaseReconciliations(accountIds);
                const ledgerSnapshots = yield* accountBalanceRepository.getLedgerBalanceSnapshots(accountIds);
                const debtLedgerBalances = yield* accountBalanceRepository.getDebtLedgerBalances(
                    accounts.filter(account => account.type === AccountTypeEnum.DEBT)
                );

                const balancesToInsert = accounts.map(account => buildBalanceInput(account, ledgerSnapshots, debtLedgerBalances));
                const storedBalances = truncate
                    ? new Map<number, typeof AccountBalanceEntityTable.$inferSelect>()
                    : new Map((yield* accountBalanceRepository.getByAccountIds(accountIds)).map(balance => [balance.accountId, balance]));
                const changedBalances = balancesToInsert.filter(({ accountId, amount }) => {
                    const stored = storedBalances.get(accountId);
                    const latestEntryCreatedAtSeconds = ledgerSnapshots.get(accountId)?.latestEntryCreatedAtSeconds;

                    return (
                        !isDefined(stored) ||
                        stored.amount !== amount ||
                        (isDefined(latestEntryCreatedAtSeconds) &&
                            latestEntryCreatedAtSeconds * millisecondsInSecond > stored.updatedAt.getTime())
                    );
                });

                if (isNotEmptyArray(changedBalances)) {
                    yield* accountBalanceRepository.bulkUpsert(changedBalances);
                }

                yield* assertDepositBalancesNotWorsened(balancesToInsert, previousDepositBalances);
            });

            const updateBalancesByAccountIds = Effect.fn('AccountBalanceIncrementalService.updateBalancesByAccountIds')(
                function* (accountIds: number[]) {
                    const uniqueAccountIds = [...new Set(accountIds)];

                    if (isEmptyArray(uniqueAccountIds)) {
                        return;
                    }

                    const accounts = yield* accountRepository.findByIdsExceptBankAuthoritative(uniqueAccountIds);
                    if (isEmptyArray(accounts)) {
                        return;
                    }

                    const previousDepositBalances = yield* getPreviousDepositBalances(accounts);

                    yield* upsertLatestBalances(accounts, false, previousDepositBalances);
                },
                effect => Db.transaction(effect)
            );

            const planBalances = Effect.fnUntraced(function* (changes: readonly BalanceChangeInterface[]) {
                const accountIds = [...new Set(changes.map(({ accountId }) => accountId))];
                const accounts = yield* accountRepository.findByIdsExceptBankAuthoritative(accountIds);
                const previousDepositBalances = yield* getPreviousDepositBalances(accounts);
                const reconciledSyncs = yield* syncRepository.findReconciledByAccountIds(accounts.map(({ id }) => id));
                const rebasesReconciliation = reconciledSyncs.some(
                    ({ accountId, reconciledAt }) =>
                        isDefined(reconciledAt) &&
                        (previousDepositBalances.has(accountId) ||
                            changes.some(
                                change => change.accountId === accountId && change.amount !== 0 && change.operatedAt <= reconciledAt
                            ))
                );

                if (rebasesReconciliation) {
                    return null;
                }

                const ledgerBalances = yield* accountBalanceRepository.getLedgerBalances(accountIds);

                for (const { accountId, amount } of changes) {
                    const previousBalance = ledgerBalances.get(accountId) ?? 0;
                    const balance = previousBalance + amount;
                    const previousDepositBalance = previousDepositBalances.get(accountId);

                    if (![previousBalance, amount, balance].every(Number.isSafeInteger)) {
                        return null;
                    }

                    ledgerBalances.set(accountId, balance);

                    if (isDefined(previousDepositBalance)) {
                        if (isDepositOverdraftWorsened(previousDepositBalance, balance)) {
                            return null;
                        }

                        previousDepositBalances.set(accountId, balance);
                    }
                }

                return ledgerBalances;
            });

            const applyChangesAtOnce = Effect.fn('AccountBalanceIncrementalService.applyChangesAtOnce')(
                function* <WriteError>(changes: readonly BalanceChangeInterface[], write: Effect.Effect<void, WriteError, Db>) {
                    const plannedBalances = yield* planBalances(changes);

                    if (!isDefined(plannedBalances)) {
                        return false;
                    }

                    const accountIds = [...plannedBalances.keys()];

                    yield* write;
                    yield* updateBalancesByAccountIds(accountIds);

                    const ledgerBalances = yield* accountBalanceRepository.getLedgerBalances(accountIds);
                    const isAsPlanned = [...plannedBalances].every(
                        ([accountId, balance]) => (ledgerBalances.get(accountId) ?? 0) === balance
                    );

                    return isAsPlanned ? true : yield* Effect.die(new Error('Balances differ from the planned changes'));
                },
                effect => Db.transaction(effect)
            );

            return {
                applyChangesAtOnce,
                updateAllBalances: Effect.fn('AccountBalanceIncrementalService.updateAllBalances')(
                    function* (truncate: boolean) {
                        const accounts = yield* accountRepository.getAllActiveAccountsExceptBankAuthoritative;
                        const previousDepositBalances = yield* getPreviousDepositBalances(accounts);

                        yield* upsertLatestBalances(accounts, truncate, previousDepositBalances);
                    },
                    effect => Db.transaction(effect)
                ),
                updateBalancesByAccountIds
            };
        })
    }
) {
    static readonly layer = Layer.effect(AccountBalanceIncrementalService, AccountBalanceIncrementalService.make).pipe(
        Layer.provide([AccountRepository.layer, AccountBalanceRepository.layer, SyncRepository.layer, BalanceAdjustmentService.layer])
    );
}
