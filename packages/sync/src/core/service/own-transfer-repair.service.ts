import { ConsolidationExecutorService, TRANSFER_PAIR_IMPLIED_RATE_TOLERANCE } from '@budgie/consolidation';
import {
    AccountNatureEnum,
    AccountRepository,
    AccountTypeEnum,
    CategorySourceEnum,
    Db,
    PRECISION,
    TransactionConsolidationTypeEnum,
    TransactionEntryTypeEnum,
    TransactionRejectedGroupRepository,
    TransactionTypeEnum,
    UNTRACKED_OWN_ACCOUNT_EXTERNAL_ID,
    UserIconNameEnum
} from '@budgie/contracts';
import { AccountBalanceIncrementalService, TransactionTransferService } from '@budgie/ledger';
import { EntryBaseValuationService, formatUtcDay } from '@budgie/market';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isNotEmptyArray, isNotEmptyString, isPositiveNumber } from '@rnw-community/shared';

import { binanceOwnTransferDetector } from '../../binance/detector/binance-own-transfer.detector';
import { enableBankingOwnTransferDetector } from '../../enable-banking/detector/enable-banking-own-transfer.detector';
import { ownTransferDetector } from '../detector/own-transfer.detector';
import { OwnTransferRepository } from '../repository/own-transfer.repository';

import type { AccountEntityInterface, ConsolidationScanScopeInterface, TransactionWithEntriesEntityInterface } from '@budgie/contracts';

export class OwnTransferRepairService extends Context.Service<OwnTransferRepairService>()('@budgie/sync/OwnTransferRepairService', {
    make: Effect.gen(function* () {
        const repository = yield* OwnTransferRepository;
        const transfers = yield* TransactionTransferService;
        const consolidation = yield* ConsolidationExecutorService;
        const balances = yield* AccountBalanceIncrementalService;
        const accountRepository = yield* AccountRepository;
        const valuation = yield* EntryBaseValuationService;
        const transactionRejectedGroupRepository = yield* TransactionRejectedGroupRepository;

        const candidateEntries = (transaction: TransactionWithEntriesEntityInterface) =>
            transaction.entries.filter(
                entry =>
                    entry.type !== TransactionEntryTypeEnum.FEE &&
                    (!isDefined(entry.categoryId) ||
                        entry.categorySource === CategorySourceEnum.MCC_DEFAULT ||
                        entry.categorySource === CategorySourceEnum.AI) &&
                    isPositiveNumber(entry.amount)
            );

        const isSingleEntry = (transaction: TransactionWithEntriesEntityInterface) =>
            candidateEntries(transaction).length === 1 &&
            transaction.entries.filter(entry => entry.type !== TransactionEntryTypeEnum.FEE).length === 1;

        const getUntrackedOwnAccount = Effect.fnUntraced(function* (instrumentId: number) {
            const existing = (yield* accountRepository.findByExternalIds([UNTRACKED_OWN_ACCOUNT_EXTERNAL_ID])).find(
                account => account.instrumentId === instrumentId
            );

            if (isDefined(existing)) {
                return existing;
            }

            return yield* accountRepository.create({
                title: 'Untracked own account',
                externalId: UNTRACKED_OWN_ACCOUNT_EXTERNAL_ID,
                instrumentId,
                type: AccountTypeEnum.BANK,
                nature: AccountNatureEnum.ASSET,
                icon: UserIconNameEnum.Wallet,
                order: 0,
                includeInNetWorth: false,
                isActive: false
            });
        });

        const pair = Effect.fnUntraced(function* (
            transaction: TransactionWithEntriesEntityInterface,
            counterpart: TransactionWithEntriesEntityInterface
        ) {
            const isExpense = candidateEntries(transaction)[0].type === TransactionEntryTypeEnum.CREDIT;
            const expense = isExpense ? transaction : counterpart;
            const income = isExpense ? counterpart : transaction;
            const [credit] = candidateEntries(expense);
            const [debit] = candidateEntries(income);

            return yield* consolidation.consolidateTransfer({
                sourceTransactionIds: [expense.id, income.id],
                allowedMovedSourceTransactionIds: [],
                canonicalInput: {
                    title: expense.title,
                    operatedAt: Math.floor(expense.operatedAt.getTime() / 1000),
                    fromAccountId: credit.accountId,
                    toAccountId: debit.accountId,
                    fromAmount: credit.amount,
                    toAmount: debit.amount,
                    exchangeRate: credit.amount / debit.amount,
                    consolidationType: TransactionConsolidationTypeEnum.TRANSFER_PAIR,
                    fromEntryExchangeRate: credit.exchangeRate,
                    toEntryExchangeRate: debit.exchangeRate,
                    fromEntryToIban: credit.toIban
                }
            });
        });

        const pushToMap = <K, V>(map: Map<K, V[]>, key: K, value: V): void => {
            const group = map.get(key) ?? [];
            group.push(value);
            map.set(key, group);
        };

        const addAffectedAccountIds = (affectedAccountIds: Set<number>, accountIds: readonly (number | null | undefined)[]): void => {
            for (const accountId of accountIds) {
                if (isDefined(accountId)) {
                    affectedAccountIds.add(accountId);
                }
            }
        };

        const getOperatedAtRange = (items: readonly TransactionWithEntriesEntityInterface[]) => {
            let minTime = items[0].operatedAt.getTime();
            let maxTime = minTime;

            for (const item of items) {
                const time = item.operatedAt.getTime();
                if (time < minTime) {
                    minTime = time;
                }
                if (time > maxTime) {
                    maxTime = time;
                }
            }

            return {
                operatedAtFrom: DateTime.toDateUtc(DateTime.makeUnsafe(minTime)),
                operatedAtTo: DateTime.toDateUtc(DateTime.makeUnsafe(maxTime))
            };
        };

        const pairUntrackedTransfers = Effect.fnUntraced(
            function* (scope: ConsolidationScanScopeInterface | null) {
                const instrumentIdByAccountId = new Map(
                    (yield* repository.findAccounts).map(account => [account.id, account.instrumentId])
                );
                const legs = (yield* repository.findUntrackedTransfers(scope)).filter(isSingleEntry);
                const horizonMs = 2 * enableBankingOwnTransferDetector.bookingHorizonMs;
                const pool =
                    isDefined(scope) && isNotEmptyArray(legs)
                        ? (yield* repository.findUntrackedTransfers({
                              operatedAtFrom: DateTime.toDateUtc(DateTime.makeUnsafe(scope.operatedAtFrom.getTime() - horizonMs)),
                              operatedAtTo: DateTime.toDateUtc(DateTime.makeUnsafe(scope.operatedAtTo.getTime() + horizonMs)),
                              transactionIds: []
                          })).filter(isSingleEntry)
                        : legs;
                const keyOf = (transaction: TransactionWithEntriesEntityInterface) => {
                    const [entry] = candidateEntries(transaction);
                    const instrumentId = instrumentIdByAccountId.get(entry.accountId);

                    return { entry, key: isDefined(instrumentId) ? `${instrumentId}:${entry.amount}` : null };
                };
                const indexed = pool.map(transaction => ({ transaction, ...keyOf(transaction) }));
                const groups = new Map<string, typeof indexed>();
                for (const item of indexed) {
                    if (isDefined(item.key)) {
                        pushToMap(groups, item.key, item);
                    }
                }
                const findCounterparts = (leg: TransactionWithEntriesEntityInterface) => {
                    const { entry, key } = keyOf(leg);

                    return Effect.filter(
                        (isDefined(key) ? (groups.get(key) ?? []) : [])
                            .filter(
                                other =>
                                    other.entry.type !== entry.type &&
                                    other.entry.accountId !== entry.accountId &&
                                    enableBankingOwnTransferDetector.pairsAcrossDays(leg, other.transaction)
                            )
                            .map(other => other.transaction),
                        other =>
                            Effect.map(transactionRejectedGroupRepository.hasRejectedGroup([leg.id, other.id]), isRejected => !isRejected)
                    );
                };

                const consumed = new Set<number>();
                const affectedAccountIds = new Set<number>();
                let paired = 0;

                for (const leg of legs) {
                    const [counterpart, ...others] = consumed.has(leg.id) ? [] : yield* findCounterparts(leg);

                    if (
                        isDefined(counterpart) &&
                        isEmptyArray(others) &&
                        (yield* findCounterparts(counterpart)).length === 1 &&
                        (yield* pair(leg, counterpart))
                    ) {
                        consumed.add(counterpart.id);
                        addAffectedAccountIds(affectedAccountIds, [
                            candidateEntries(leg)[0].accountId,
                            candidateEntries(counterpart)[0].accountId,
                            leg.untrackedAccountId,
                            counterpart.untrackedAccountId
                        ]);
                        paired += 1;
                    }
                }

                if (affectedAccountIds.size > 0) {
                    yield* balances.updateBalancesByAccountIds([...affectedAccountIds]);
                }

                return paired;
            },
            effect => Db.transaction(effect)
        );

        const findDecisions = Effect.fnUntraced(function* (scope: ConsolidationScanScopeInterface | null) {
            const accounts = yield* repository.findAccounts;
            const accountsById = new Map(accounts.map(account => [account.id, account]));
            const cardMatches = (transaction: TransactionWithEntriesEntityInterface) =>
                accounts.filter(
                    candidate =>
                        candidate.id !== candidateEntries(transaction)[0].accountId &&
                        ownTransferDetector.matchesAccount(transaction.title, candidate)
                );
            const isCompatible = (matches: readonly AccountEntityInterface[], accountId: number) =>
                isEmptyArray(matches) || matches.some(match => match.id === accountId);
            const identities = (yield* repository.findIdentities).map(identity => identity.label).filter(isNotEmptyString);
            const hasOwnSignal = (transaction: TransactionWithEntriesEntityInterface, matches = cardMatches(transaction)) =>
                isNotEmptyArray(matches) ||
                ownTransferDetector.matches(transaction.title, identities) ||
                ownTransferDetector.matchesAbbreviatedName(transaction.title, identities) ||
                binanceOwnTransferDetector.matches(transaction);
            const transactions = (yield* repository.findCandidates(scope, identities)).filter(isSingleEntry);
            const candidates = transactions.flatMap(transaction => {
                const [entry] = candidateEntries(transaction);
                const account = accountsById.get(entry.accountId);
                const matches = cardMatches(transaction);
                const ownSignal = hasOwnSignal(transaction, matches);
                const canFallback = ownSignal && binanceOwnTransferDetector.allowsFallback(transaction, account?.instrument.type);

                return isDefined(account) && ownSignal ? [{ transaction, account, matches, canFallback }] : [];
            });

            const untrackedTransfers = (yield* repository.findUntrackedTransfers(scope)).filter(isSingleEntry);

            if (isEmptyArray(candidates) && isEmptyArray(untrackedTransfers)) {
                return null;
            }

            const findPlausibleOpposites = Effect.fnUntraced(function* (sources: TransactionWithEntriesEntityInterface[]) {
                const links = yield* repository.findOpposites(sources.map(transaction => transaction.id));
                const eligible = (yield* repository.findTransactions(
                    null,
                    links.map(link => link.oppositeId)
                )).filter(isSingleEntry);
                const eligibleById = new Map(eligible.map(transaction => [transaction.id, transaction]));
                const sourcesById = new Map(sources.map(transaction => [transaction.id, transaction]));

                return {
                    eligible,
                    rejectedTransactionIds: new Set(
                        links.flatMap(link => (link.isRejected === 1 ? [link.transactionId, link.oppositeId] : []))
                    ),
                    links: links.filter(link => {
                        const opposite = eligibleById.get(link.oppositeId);
                        const source = sourcesById.get(link.transactionId);

                        return (
                            link.isRejected === 0 &&
                            isDefined(opposite) &&
                            isDefined(source) &&
                            (accountsById.get(candidateEntries(opposite)[0].accountId)?.instrumentId ===
                                accountsById.get(candidateEntries(source)[0].accountId)?.instrumentId ||
                                hasOwnSignal(opposite))
                        );
                    })
                };
            });
            const foundOpposites = yield* findPlausibleOpposites([
                ...candidates.map(candidate => candidate.transaction),
                ...untrackedTransfers
            ]);
            const opposites = foundOpposites.links;
            const eligibleOpposites = foundOpposites.eligible;
            const reverseOpposites = (yield* findPlausibleOpposites(eligibleOpposites)).links;
            const competingUntrackedTransfers = isEmptyArray(eligibleOpposites)
                ? []
                : (yield* repository.findUntrackedTransfers({
                      ...getOperatedAtRange(eligibleOpposites),
                      transactionIds: []
                  })).filter(isSingleEntry);
            const untrackedOpposites = (yield* findPlausibleOpposites(competingUntrackedTransfers)).links;
            const oppositesByTransactionId = new Map<number, typeof opposites>();
            for (const link of opposites) {
                pushToMap(oppositesByTransactionId, link.transactionId, link);
            }
            const eligibleOppositesById = new Map(eligibleOpposites.map(candidate => [candidate.id, candidate]));
            const reverseOppositeIdsByTransactionId = new Map<number, number[]>();
            for (const link of reverseOpposites) {
                pushToMap(reverseOppositeIdsByTransactionId, link.transactionId, link.oppositeId);
            }
            const untrackedOppositeTransactionIdsByOppositeId = new Map<number, number[]>();
            for (const link of untrackedOpposites) {
                pushToMap(untrackedOppositeTransactionIdsByOppositeId, link.oppositeId, link.transactionId);
            }
            const untrackedAccountIdByTransferId = new Map(
                untrackedTransfers.flatMap(transfer =>
                    isDefined(transfer.untrackedAccountId) ? [[transfer.id, transfer.untrackedAccountId] as const] : []
                )
            );
            const separatedTransactionIds = yield* transactionRejectedGroupRepository.findIdsInRejectedGroups(
                candidates.map(candidate => candidate.transaction.id)
            );
            const operatedAtRange = getOperatedAtRange([...candidates.map(candidate => candidate.transaction), ...untrackedTransfers]);
            const rangeRates = yield* valuation.makeRangeRates(
                formatUtcDay(operatedAtRange.operatedAtFrom),
                formatUtcDay(operatedAtRange.operatedAtTo)
            );
            const historicalRateCache = new Map<string, number | null>();
            const resolveHistoricalRate = Effect.fnUntraced(function* (
                sourceInstrumentId: number,
                targetInstrumentId: number,
                operatedAt: Date
            ) {
                const dateKey = formatUtcDay(operatedAt);
                const cacheKey = `${sourceInstrumentId}:${targetInstrumentId}:${dateKey}`;
                if (historicalRateCache.has(cacheKey)) {
                    return historicalRateCache.get(cacheKey) ?? null;
                }

                const rate = yield* rangeRates.rate(sourceInstrumentId, targetInstrumentId, dateKey);
                historicalRateCache.set(cacheKey, rate);

                return rate;
            });
            const isWithinMarketRate = Effect.fnUntraced(function* (
                transaction: TransactionWithEntriesEntityInterface,
                instrumentId: number,
                counterpart: TransactionWithEntriesEntityInterface
            ) {
                const counterpartInstrumentId = accountsById.get(candidateEntries(counterpart)[0].accountId)?.instrumentId;
                if (counterpartInstrumentId === instrumentId) {
                    return true;
                }
                if (!isDefined(counterpartInstrumentId)) {
                    return false;
                }
                const rate = yield* resolveHistoricalRate(counterpartInstrumentId, instrumentId, transaction.operatedAt);
                const [{ amount }] = candidateEntries(transaction);

                return (
                    isPositiveNumber(rate) &&
                    Math.abs(candidateEntries(counterpart)[0].amount * rate - amount) <= amount * TRANSFER_PAIR_IMPLIED_RATE_TOLERANCE
                );
            });
            const getCompetitors = (counterpartId: number | null) =>
                new Set(
                    isDefined(counterpartId)
                        ? [
                              ...(reverseOppositeIdsByTransactionId.get(counterpartId) ?? []),
                              ...(untrackedOppositeTransactionIdsByOppositeId.get(counterpartId) ?? [])
                          ]
                        : []
                );
            const isPairable = Effect.fnUntraced(function* (
                transaction: TransactionWithEntriesEntityInterface,
                account: Pick<AccountEntityInterface, 'id' | 'instrumentId'>,
                matches: readonly AccountEntityInterface[],
                counterpart: TransactionWithEntriesEntityInterface
            ) {
                const competitors = getCompetitors(counterpart.id);

                return (
                    isDefined(counterpart.externalSource) &&
                    competitors.size === 1 &&
                    competitors.has(transaction.id) &&
                    ((transaction.type === TransactionTypeEnum.TRANSFER &&
                        (yield* isWithinMarketRate(transaction, account.instrumentId, counterpart))) ||
                        (account.instrumentId === accountsById.get(candidateEntries(counterpart)[0].accountId)?.instrumentId &&
                            Math.abs(candidateEntries(transaction)[0].amount - candidateEntries(counterpart)[0].amount) <=
                                PRECISION / 100)) &&
                    isCompatible(matches, candidateEntries(counterpart)[0].accountId) &&
                    isCompatible(cardMatches(counterpart), account.id)
                );
            });
            const decisions = (yield* Effect.forEach(
                [
                    ...untrackedTransfers.flatMap(transaction => {
                        const account = accountsById.get(candidateEntries(transaction)[0].accountId);

                        return isDefined(account) ? [{ transaction, account, matches: cardMatches(transaction), canFallback: false }] : [];
                    }),
                    ...candidates
                ],
                Effect.fnUntraced(function* ({ transaction, account, matches, canFallback }) {
                    const links = oppositesByTransactionId.get(transaction.id) ?? [];
                    const counterpart = links.length === 1 ? eligibleOppositesById.get(links[0].oppositeId) : null;

                    if (isDefined(counterpart) && (yield* isPairable(transaction, account, matches, counterpart))) {
                        return { transaction, counterpart, target: null, untrackedInstrumentId: null };
                    }
                    if (
                        transaction.type === TransactionTypeEnum.TRANSFER ||
                        foundOpposites.rejectedTransactionIds.has(transaction.id) ||
                        separatedTransactionIds.has(transaction.id)
                    ) {
                        return null;
                    }
                    if (
                        isEmptyArray(links) &&
                        matches.length === 1 &&
                        !isDefined(matches[0].integrationId) &&
                        !isDefined(matches[0].externalSource) &&
                        matches[0].instrumentId === account.instrumentId
                    ) {
                        return { transaction, counterpart: null, target: matches[0], untrackedInstrumentId: null };
                    }
                    if (isEmptyArray(links) && isEmptyArray(matches) && canFallback) {
                        return { transaction, counterpart: null, target: null, untrackedInstrumentId: account.instrumentId };
                    }

                    return null;
                })
            )).filter(isDefined);

            return { decisions, untrackedAccountIdByTransferId };
        });

        return {
            repair: Effect.fn('OwnTransferRepairService.repair')(function* (scope: ConsolidationScanScopeInterface | null = null) {
                const reservedAccounts = (yield* accountRepository.findByExternalIds([UNTRACKED_OWN_ACCOUNT_EXTERNAL_ID])).filter(
                    account => account.isActive || account.includeInNetWorth
                );
                if (isNotEmptyArray(reservedAccounts)) {
                    yield* Db.transaction(
                        Effect.gen(function* () {
                            for (const account of reservedAccounts) {
                                yield* accountRepository.updateById(account.id, { isActive: false, includeInNetWorth: false });
                            }
                        })
                    );
                }
                const searchedAtChanges = yield* Db.totalChanges;
                const search = yield* findDecisions(scope);

                if (!isDefined(search)) {
                    return 0;
                }

                const repaired = yield* Db.transaction(
                    Effect.gen(function* () {
                        const isStale = (yield* Db.totalChanges) !== searchedAtChanges;
                        const current = isStale ? yield* findDecisions(scope) : search;

                        if (!isDefined(current)) {
                            return 0;
                        }

                        const { decisions, untrackedAccountIdByTransferId } = current;
                        const consumed = new Set<number>();
                        const affectedAccountIds = new Set<number>();
                        let repaired = 0;

                        for (const { transaction, counterpart, target, untrackedInstrumentId } of decisions) {
                            if (!consumed.has(transaction.id)) {
                                const destination = isDefined(untrackedInstrumentId)
                                    ? yield* getUntrackedOwnAccount(untrackedInstrumentId)
                                    : target;
                                const changed = isDefined(counterpart)
                                    ? yield* pair(transaction, counterpart)
                                    : isDefined(destination) &&
                                      (yield* transfers
                                          .convertToTransferAccount(transaction.id, destination.id)
                                          .pipe(Effect.catchTag('DepositNegativeBalanceError', () => Effect.succeed(false))));

                                if (changed) {
                                    consumed.add(transaction.id);
                                    if (isDefined(counterpart)) {
                                        consumed.add(counterpart.id);
                                        addAffectedAccountIds(affectedAccountIds, [
                                            candidateEntries(transaction)[0].accountId,
                                            candidateEntries(counterpart)[0].accountId,
                                            untrackedAccountIdByTransferId.get(transaction.id)
                                        ]);
                                    }
                                    repaired += 1;
                                }
                            }
                        }

                        if (affectedAccountIds.size > 0) {
                            yield* balances.updateBalancesByAccountIds([...affectedAccountIds]);
                        }

                        return repaired;
                    })
                );

                return repaired + (yield* pairUntrackedTransfers(scope));
            })
        };
    })
}) {
    static readonly layer = Layer.effect(OwnTransferRepairService, OwnTransferRepairService.make).pipe(
        Layer.provide([
            OwnTransferRepository.layer,
            TransactionTransferService.layer,
            ConsolidationExecutorService.layer,
            AccountBalanceIncrementalService.layer,
            AccountRepository.layer,
            EntryBaseValuationService.layer,
            TransactionRejectedGroupRepository.layer
        ])
    );
}
