import { ConsolidationCoordinatorService } from '@budgie/consolidation';
import { ExternalSourceEnum, PRECISION, TransactionConsolidationTypeEnum } from '@budgie/contracts';
import { AccountBalanceIncrementalService, TransactionService, TransferConsolidationService } from '@budgie/ledger';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    P2P_OPERATED_AT,
    P2P_UAH_TOTAL,
    requireInstrument,
    seed,
    seedBankPair,
    seedP2pFiatTransferFixture,
    seedP2pIncome,
    TestLayer,
    testQueryService
} from '../../harness';

const P2P_QUOTED_UNIT_PRICE = 40 * PRECISION;
const P2P_ALTERNATIVE_BANK_AMOUNT = 4100 * PRECISION;
const BRIDGE_AMOUNT = 5000 * PRECISION;
const BRIDGE_OPERATED_AT = new Date('2026-05-20T18:38:00Z');

const fetchParentId = (transactionId: number) =>
    Effect.map(testQueryService.findTransactionById(transactionId), transaction => transaction.consolidationParentTransactionId);

const seedP2pBuyWithBankCharge = (orderId: string, bankExternalId: string, bankAmount: number, offsetMs: number) =>
    Effect.gen(function* () {
        const { uah, bankAccount, binanceAccount } = yield* seedP2pFiatTransferFixture();
        const p2pBuy = yield* seedP2pIncome(orderId, binanceAccount.id, {
            quotedInstrumentId: uah.id,
            quotedAmount: P2P_UAH_TOTAL,
            quotedUnitPrice: P2P_QUOTED_UNIT_PRICE
        });
        const bankCharge = yield* seedBankPair.expense(
            { externalId: bankExternalId, operatedAt: new Date(P2P_OPERATED_AT.getTime() + offsetMs) },
            { accountId: bankAccount.id, amount: bankAmount }
        );

        return { bankAccount, p2pBuy, bankCharge };
    });

describe('consolidation/rejected-group-candidates', () => {
    it.effect('pairs a separated P2P buy with the next bank charge instead of letting the separated charge hide it', () =>
        Effect.gen(function* () {
            const consolidation = yield* TransferConsolidationService;
            const coordinator = yield* ConsolidationCoordinatorService;
            const transactionService = yield* TransactionService;
            const { bankAccount, p2pBuy } = yield* seedP2pBuyWithBankCharge('binance:c2c:order-1', 'bank-auth', P2P_UAH_TOTAL, 1000);
            const bankAlternative = yield* seedBankPair.expense(
                { externalId: 'bank-alt', operatedAt: new Date(P2P_OPERATED_AT.getTime() + 2000) },
                { accountId: bankAccount.id, amount: P2P_ALTERNATIVE_BANK_AMOUNT }
            );

            expect((yield* consolidation.consolidate(null)).consolidated).toBe(1);
            yield* transactionService.revertConsolidationByUser(
                (yield* testQueryService.fetchCanonicalsOfType(TransactionConsolidationTypeEnum.P2P_FIAT_TRANSFER))[0].id
            );

            expect((yield* consolidation.consolidate(null)).consolidated).toBe(1);
            const canonicalId = yield* fetchParentId(p2pBuy.id);

            expect(canonicalId).not.toBeNull();
            expect(yield* fetchParentId(bankAlternative.id)).toBe(canonicalId);
            expect(yield* coordinator.countAutoCandidates(null)).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps a valid P2P transfer when a charge separated from the same order arrives later', () =>
        Effect.gen(function* () {
            const consolidation = yield* TransferConsolidationService;
            const { bankAccount, p2pBuy, bankCharge } = yield* seedP2pBuyWithBankCharge(
                'binance:c2c:order-2',
                'bank-alt-2',
                P2P_ALTERNATIVE_BANK_AMOUNT,
                2000
            );

            expect((yield* consolidation.consolidate(null)).consolidated).toBe(1);
            const canonicalId = yield* fetchParentId(p2pBuy.id);

            const separatedCharge = yield* seedBankPair.expense(
                { externalId: 'bank-auth-2', operatedAt: new Date(P2P_OPERATED_AT.getTime() + 1000) },
                { accountId: bankAccount.id, amount: P2P_UAH_TOTAL }
            );

            yield* seed.rejectedGroup([p2pBuy.id, separatedCharge.id]);
            yield* Effect.flatMap(AccountBalanceIncrementalService, service => service.updateAllBalances(true));
            yield* consolidation.consolidate(null);

            expect(canonicalId).not.toBeNull();
            expect(yield* fetchParentId(p2pBuy.id)).toBe(canonicalId);
            expect(yield* fetchParentId(bankCharge.id)).toBe(canonicalId);
            expect(yield* fetchParentId(separatedCharge.id)).toBeNull();
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('pairs a separated IBAN bridge expense with the next bridge income instead of leaving both unmatched', () =>
        Effect.gen(function* () {
            const consolidation = yield* TransferConsolidationService;
            const coordinator = yield* ConsolidationCoordinatorService;
            const eur = yield* requireInstrument('EUR');
            const uah = yield* requireInstrument('UAH');
            const transferMcc = yield* testQueryService.findMccByCode('4829');
            const sourceAccount = yield* seed.bankSyncAccount('Source EUR', ExternalSourceEnum.MONOBANK, 'UA-BRIDGE-SRC', eur.id);
            const bridgeAccount = yield* seed.bankSyncAccount('Bridge UAH', ExternalSourceEnum.MONOBANK, 'UA-BRIDGE-MID', uah.id);
            const targetAccount = yield* seed.bankSyncAccount('Target UAH', ExternalSourceEnum.MONOBANK, 'UA-BRIDGE-DST', uah.id);
            const seedBridgeIncome = (externalId: string, offsetMs: number) =>
                seed.bankPairIncome(
                    { externalId, operatedAt: new Date(BRIDGE_OPERATED_AT.getTime() + offsetMs) },
                    {
                        accountId: bridgeAccount.id,
                        amount: BRIDGE_AMOUNT,
                        exchangeRate: 40,
                        mccCategoryId: transferMcc.id,
                        toIban: sourceAccount.iban
                    }
                );
            const nearIncome = yield* seedBridgeIncome('bridge-income-near', 0);
            const farIncome = yield* seedBridgeIncome('bridge-income-far', 30_000);
            const bridgeExpense = yield* seed.bankPairExpense(
                { externalId: 'bridge-expense', operatedAt: new Date(BRIDGE_OPERATED_AT.getTime() + 1000) },
                { accountId: bridgeAccount.id, amount: BRIDGE_AMOUNT, mccCategoryId: transferMcc.id, toIban: targetAccount.iban }
            );

            yield* seed.rejectedGroup([nearIncome.id, bridgeExpense.id]);

            expect((yield* consolidation.consolidate(null)).consolidated).toBe(1);
            const canonicalId = yield* fetchParentId(bridgeExpense.id);

            expect(canonicalId).not.toBeNull();
            expect(yield* fetchParentId(farIncome.id)).toBe(canonicalId);
            expect(yield* fetchParentId(nearIncome.id)).toBeNull();
            expect(yield* coordinator.countAutoCandidates(null)).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );
});
