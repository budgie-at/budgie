import { ConsolidationCandidateRepository, ConsolidationCoordinatorService, UnconsolidationService } from '@budgie/consolidation';
import { Db, TransactionConsolidationRepository, TransactionRejectedGroupRepository } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Semaphore from 'effect/Semaphore';

import { isDefined, isNotEmptyArray, isPositiveNumber } from '@rnw-community/shared';

import { LedgerWorkload } from '../../@generic/port/ledger-workload.port';
import { TransferConsolidationBankFlow } from '../../@generic/port/transfer-consolidation-bank-flow.port';
import { AccountBalanceIncrementalService } from '../../account/service/account-balance-incremental.service';
import { DepositPayoutService } from '../../account/service/deposit-payout.service';
import { InstallmentPlanService } from '../../installment/service/installment-plan.service';

import { TransactionDebtSettlementService } from './transaction-debt-settlement.service';
import { TransactionTransferService } from './transaction-transfer.service';

import type { ConsolidationScanScopeInterface } from '@budgie/contracts';

export class TransferConsolidationService extends Context.Service<TransferConsolidationService>()(
    '@budgie/ledger/TransferConsolidationService',
    {
        make: Effect.gen(function* () {
            const ledgerWorkload = yield* LedgerWorkload;
            const bankFlow = yield* TransferConsolidationBankFlow;
            const consolidationCoordinatorService = yield* ConsolidationCoordinatorService;
            const accountBalanceIncrementalService = yield* AccountBalanceIncrementalService;
            const installmentPlanService = yield* InstallmentPlanService;
            const transactionDebtSettlementService = yield* TransactionDebtSettlementService;
            const consolidationCandidateRepository = yield* ConsolidationCandidateRepository;
            const transactionTransferService = yield* TransactionTransferService;
            const depositPayoutService = yield* DepositPayoutService;
            const unconsolidationService = yield* UnconsolidationService;
            const transactionRejectedGroupRepository = yield* TransactionRejectedGroupRepository;
            const transactionConsolidationRepository = yield* TransactionConsolidationRepository;
            const exclusive = yield* Semaphore.make(1);

            const runExclusive = <A, E, R>(effect: Effect.Effect<A, E, R>) => exclusive.withPermit(ledgerWorkload.runForeground(effect));

            const updateBalancesAfterConsolidation = Effect.fnUntraced(function* (consolidated: number) {
                if (isPositiveNumber(consolidated)) {
                    yield* accountBalanceIncrementalService.updateAllBalances(true);
                }
            });

            const rebuildBalancesOnError = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
                Effect.onError(effect, () => Effect.ignoreCause(accountBalanceIncrementalService.updateAllBalances(true)));

            const convertHouseholdTransfers = Effect.fnUntraced(function* (scope: ConsolidationScanScopeInterface | null) {
                const candidates = yield* consolidationCandidateRepository.findHouseholdManualAccountTransferCandidates(scope);
                let converted = 0;

                for (const candidate of candidates) {
                    const isConverted = yield* transactionTransferService
                        .convertToTransferAccount(candidate.transactionId, candidate.targetAccountId)
                        .pipe(
                            Effect.catchTags({
                                DepositNegativeBalanceError: () => Effect.succeed(false)
                            })
                        );

                    if (isConverted) {
                        converted += 1;
                    }
                }

                return converted;
            });

            return {
                consolidate: Effect.fn('TransferConsolidationService.consolidate')(function* (
                    scope: ConsolidationScanScopeInterface | null
                ) {
                    yield* bankFlow.prepare(scope);

                    const result = yield* Effect.gen(function* () {
                        const coordinated = yield* consolidationCoordinatorService.consolidate(scope);
                        const converted = yield* convertHouseholdTransfers(scope);
                        const familyTransferIds = yield* consolidationCandidateRepository.findFamilyTransferIds(scope);

                        if (isNotEmptyArray(familyTransferIds)) {
                            yield* transactionConsolidationRepository.markAsTransfers(familyTransferIds);
                        }

                        yield* updateBalancesAfterConsolidation(coordinated.consolidated);

                        return {
                            found: coordinated.found + converted,
                            consolidated: coordinated.consolidated + converted
                        };
                    }).pipe(rebuildBalancesOnError);

                    yield* depositPayoutService.reconcile(scope);
                    yield* installmentPlanService.attachDueParts();
                    yield* transactionDebtSettlementService.repairDebtPaymentCategories();
                    yield* bankFlow.repair(scope);

                    const hasRefusedCandidate = result.found > result.consolidated;
                    const merged =
                        !isDefined(scope) && hasRefusedCandidate
                            ? yield* consolidationCoordinatorService
                                  .mergeLeftoverIncomes()
                                  .pipe(Effect.tap(updateBalancesAfterConsolidation), rebuildBalancesOnError)
                            : 0;

                    return { found: result.found + merged, consolidated: result.consolidated + merged };
                }, runExclusive),
                separateRejectedGroups: Effect.fn('TransferConsolidationService.separateRejectedGroups')(
                    function* () {
                        const { affectedAccountIds } = yield* unconsolidationService.unconsolidateAllNested(
                            transactionRejectedGroupRepository.findCanonicalsContainingRejectedGroup
                        );

                        if (isNotEmptyArray(affectedAccountIds)) {
                            yield* accountBalanceIncrementalService.updateBalancesByAccountIds(affectedAccountIds);
                        }
                    },
                    effect => Db.transaction(effect),
                    runExclusive
                ),
                moveAtmCashWithdrawalsToCash: Effect.fn('TransferConsolidationService.moveAtmCashWithdrawalsToCash')(function* (
                    transactionIds: readonly number[]
                ) {
                    const consolidated = yield* consolidationCoordinatorService.moveAtmCashWithdrawalsToCash(transactionIds);

                    yield* updateBalancesAfterConsolidation(consolidated);

                    return consolidated;
                }, runExclusive)
            };
        })
    }
) {
    static readonly layer = Layer.effect(TransferConsolidationService, TransferConsolidationService.make).pipe(
        Layer.provide([
            ConsolidationCoordinatorService.layer,
            ConsolidationCandidateRepository.layer,
            AccountBalanceIncrementalService.layer,
            InstallmentPlanService.layer,
            TransactionDebtSettlementService.layer,
            TransactionTransferService.layer,
            DepositPayoutService.layer,
            UnconsolidationService.layer,
            TransactionConsolidationRepository.layer,
            TransactionRejectedGroupRepository.layer
        ])
    );
}
