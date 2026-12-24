import { TransactionCategorizeInboxRepository } from '@budgie/categorization';
import {
    AccountRepository,
    CategoryEntityTable,
    CategorySourceEnum,
    DEFAULT_TRANSACTION_FILTER,
    DebtEventDirectionEnum,
    DebtEventEntityTable,
    DebtEventSourceEnum,
    ExternalSourceEnum,
    InstallmentPlanRepository,
    PRECISION,
    TransactionEntryEntityTable,
    TransactionEntityTable,
    TransactionRepository,
    TransactionTypeEnum
} from '@budgie/contracts';
import {
    AccountBalanceIncrementalService,
    DebtAccountService,
    InstallmentPlanService,
    TransactionDebtSettlementService,
    TransferConsolidationService
} from '@budgie/ledger';
import { describe, expect, it } from '@effect/vitest';
import { and, eq, inArray } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { fetchAccountBalance, fetchDebtProgress, seed, seedBankSyncAccount, testDb, TestLayer } from '../../harness';

const toMicroUnits = (amount: number): number => Math.round(amount * PRECISION);

const seedPart = (accountId: number, title: string, amount: number, operatedAt: Date) =>
    seed.manualExpense({ accountId, title, amount: toMicroUnits(amount), operatedAt, externalSource: ExternalSourceEnum.MONOBANK });

const seedPlanWithPayoff = Effect.fnUntraced(function* (iban: string, payoffAmount: number, payoffAt: Date) {
    const card = yield* seedBankSyncAccount('Black', ExternalSourceEnum.MONOBANK, iban);
    const first = yield* seedPart(card.id, 'Платіж Tech Shop', 100, new Date(2026, 0, 28, 10));
    const payoff = yield* seedPart(card.id, 'Дострокове погашення Tech Shop', payoffAmount, payoffAt);

    return { card, first, payoff };
});

const seedMonthlyPayoffParts = Effect.fnUntraced(function* (iban: string, merchant: string) {
    const card = yield* seedBankSyncAccount('Black', ExternalSourceEnum.MONOBANK, iban);
    const first = yield* seedPart(card.id, `Платіж ${merchant}`, 100, new Date(2026, 1, 28, 23, 9));
    const second = yield* seedPart(card.id, `Щомісячний платіж ${merchant}`, 100, new Date(2026, 2, 28, 9, 13));

    return { card, first, second };
});

const convert = Effect.fnUntraced(function* (transactionId: number, installmentCount: number, totalAmount: number) {
    const installmentPlanService = yield* InstallmentPlanService;

    return yield* installmentPlanService.convertExpense({
        transactionId,
        installmentCount,
        totalAmount: toMicroUnits(totalAmount),
        title: 'Plan'
    });
});

const convertWithSchedule = Effect.fnUntraced(function* (transactionId: number, installmentCount: number, totalAmount: number) {
    const { accountId } = yield* convert(transactionId, installmentCount, totalAmount);
    const installmentPlanRepository = yield* InstallmentPlanRepository;

    return { accountId, schedule: yield* installmentPlanRepository.getSchedule(accountId) };
});

const runPostSync = Effect.fnUntraced(function* () {
    const transferConsolidationService = yield* TransferConsolidationService;

    yield* transferConsolidationService.consolidate(null);
});

const convertAndSyncPayoffPlan = (transactionId: number) => convert(transactionId, 3, 300).pipe(Effect.tap(runPostSync));

const syncAndExpectPaidOff = Effect.fnUntraced(function* (accountId: number) {
    yield* runPostSync();

    expect((yield* fetchDebtProgress(accountId)).outstandingAmount).toBe(0);
    expect(yield* fetchAccountBalance(accountId)).toBe(0);
});

const fetchAttachedTransactionIds = Effect.fnUntraced(function* (debtAccountId: number) {
    const rows = yield* testDb
        .select({ transactionId: DebtEventEntityTable.transactionId })
        .from(DebtEventEntityTable)
        .where(eq(DebtEventEntityTable.debtAccountId, debtAccountId));

    return rows.map(row => row.transactionId).filter(isDefined);
});

const fetchDebtEventsForPlan = Effect.fnUntraced(function* (debtAccountId: number) {
    return yield* testDb
        .select({ id: DebtEventEntityTable.id, transactionId: DebtEventEntityTable.transactionId })
        .from(DebtEventEntityTable)
        .where(eq(DebtEventEntityTable.debtAccountId, debtAccountId));
});

const fetchDebtEventAmounts = Effect.fnUntraced(function* (debtAccountId: number, direction: DebtEventDirectionEnum) {
    const rows = yield* testDb
        .select({ source: DebtEventEntityTable.source, amount: DebtEventEntityTable.amount })
        .from(DebtEventEntityTable)
        .where(and(eq(DebtEventEntityTable.debtAccountId, debtAccountId), eq(DebtEventEntityTable.direction, direction)));

    return rows;
});

const fetchManualDebtEventDates = Effect.fnUntraced(function* (debtAccountId: number) {
    const rows = yield* testDb
        .select({ direction: DebtEventEntityTable.direction, operatedAt: DebtEventEntityTable.operatedAt })
        .from(DebtEventEntityTable)
        .where(and(eq(DebtEventEntityTable.debtAccountId, debtAccountId), eq(DebtEventEntityTable.source, DebtEventSourceEnum.MANUAL)));

    return rows;
});

const fetchEntryCategory = Effect.fnUntraced(function* (transactionId: number) {
    const [entry] = yield* testDb
        .select({ categoryId: TransactionEntryEntityTable.categoryId, categorySource: TransactionEntryEntityTable.categorySource })
        .from(TransactionEntryEntityTable)
        .where(eq(TransactionEntryEntityTable.transactionId, transactionId));

    return entry;
});

const setEntryCategory = (transactionId: number, categoryId: number | null, categorySource: CategorySourceEnum) =>
    testDb
        .update(TransactionEntryEntityTable)
        .set({ categoryId, categorySource })
        .where(eq(TransactionEntryEntityTable.transactionId, transactionId));

describe('installment plan', () => {
    it.effect('propagates the user category of one part to uncategorized and machine-guessed siblings and to later parts', () =>
        Effect.gen(function* () {
            const installmentPlanService = yield* InstallmentPlanService;
            const inboxRepository = yield* TransactionCategorizeInboxRepository;
            const categories = yield* testDb.select({ id: CategoryEntityTable.id }).from(CategoryEntityTable);
            const [userCategory, aiCategory, otherUserCategory] = categories.map(category => category.id);
            const card = yield* seedBankSyncAccount('Black', ExternalSourceEnum.MONOBANK, 'UA-category');
            const first = yield* seedPart(card.id, 'Платіж Tech Shop', 100, new Date(2026, 7, 12, 10));
            const second = yield* seedPart(card.id, 'Щомісячний платіж Tech Shop', 100, new Date(2026, 8, 12, 10));
            const third = yield* seedPart(card.id, 'Щомісячний платіж Tech Shop', 100, new Date(2026, 9, 12, 10));
            const { accountId } = yield* convert(first.id, 4, 400);

            yield* setEntryCategory(first.id, aiCategory, CategorySourceEnum.AI);
            yield* setEntryCategory(second.id, userCategory, CategorySourceEnum.USER);
            yield* installmentPlanService.attachDueParts();

            expect(yield* fetchEntryCategory(first.id)).toEqual({
                categoryId: userCategory,
                categorySource: CategorySourceEnum.DEBT_SETTLEMENT
            });
            expect(yield* fetchEntryCategory(second.id)).toEqual({ categoryId: userCategory, categorySource: CategorySourceEnum.USER });
            expect(yield* fetchEntryCategory(third.id)).toEqual({
                categoryId: userCategory,
                categorySource: CategorySourceEnum.DEBT_SETTLEMENT
            });

            yield* setEntryCategory(third.id, otherUserCategory, CategorySourceEnum.USER);
            yield* installmentPlanService.attachDueParts();

            expect(yield* fetchEntryCategory(third.id)).toEqual({ categoryId: otherUserCategory, categorySource: CategorySourceEnum.USER });

            const fourth = yield* seedPart(card.id, 'Щомісячний платіж Tech Shop', 100, new Date(2026, 10, 12, 10));

            yield* installmentPlanService.attachDueParts();

            expect(yield* fetchAttachedTransactionIds(accountId)).toContain(fourth.id);
            expect((yield* fetchEntryCategory(fourth.id)).categoryId).toBe(otherUserCategory);

            const inboxIds = (yield* inboxRepository.findUncategorizedRows(DEFAULT_TRANSACTION_FILTER)).map(row => row.transactionId);

            expect(inboxIds).not.toContain(fourth.id);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps an uncategorized installment part in the categorize inbox while no sibling is categorized', () =>
        Effect.gen(function* () {
            const inboxRepository = yield* TransactionCategorizeInboxRepository;
            const card = yield* seedBankSyncAccount('Black', ExternalSourceEnum.MONOBANK, 'UA-inbox');
            const first = yield* seedPart(card.id, 'Платіж Tech Shop', 100, new Date(2026, 7, 12, 10));

            yield* convert(first.id, 3, 300);

            const inboxIds = (yield* inboxRepository.findUncategorizedRows(DEFAULT_TRANSACTION_FILTER)).map(row => row.transactionId);

            expect(inboxIds).toContain(first.id);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('converts the itbox first part, attaches existing and synced parts and keeps their category', () =>
        Effect.gen(function* () {
            const card = yield* seedBankSyncAccount('Black', ExternalSourceEnum.MONOBANK, 'UA-itbox');
            const first = yield* seedPart(card.id, 'Платіж itbox.ua', 28_058.33, new Date(2026, 7, 12, 10));
            const second = yield* seedPart(card.id, 'Щомісячний платіж itbox.ua', 28_058.34, new Date(2026, 8, 12, 9));
            const { accountId } = yield* convert(first.id, 3, 84_175);
            const progress = yield* fetchDebtProgress(accountId);
            const parts = yield* testDb
                .select({ type: TransactionEntityTable.type, categoryId: TransactionEntryEntityTable.categoryId })
                .from(TransactionEntityTable)
                .innerJoin(TransactionEntryEntityTable, eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id))
                .where(inArray(TransactionEntityTable.id, [first.id, second.id]));

            expect(progress.paidAmount).toBe(toMicroUnits(56_116.67));
            expect(progress.outstandingAmount).toBe(toMicroUnits(28_058.33));
            expect(yield* fetchAccountBalance(accountId)).toBe(-toMicroUnits(28_058.33));
            expect(parts).toEqual([
                { type: TransactionTypeEnum.EXPENSE, categoryId: null },
                { type: TransactionTypeEnum.EXPENSE, categoryId: null }
            ]);

            const installmentPlanRepository = yield* InstallmentPlanRepository;
            const schedule = yield* installmentPlanRepository.getSchedule(accountId);

            expect(schedule?.paidCount).toBe(2);
            expect(schedule?.nextDueAt?.getDate()).toBe(12);
            expect(schedule?.nextAmount).toBe(toMicroUnits(28_058.33));

            yield* seedPart(card.id, 'Щомісячний платіж itbox.ua', 28_058.33, new Date(2026, 9, 11, 9));
            yield* syncAndExpectPaidOff(accountId);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('attaches a YABLUKA part under a different legal name and skips an unprefixed same-amount expense', () =>
        Effect.gen(function* () {
            const card = yield* seedBankSyncAccount('Black', ExternalSourceEnum.MONOBANK, 'UA-yabluka');
            const first = yield* seedPart(card.id, 'Платіж YABLUKA🔥', 13_166, new Date(2025, 7, 12, 10));
            const { accountId } = yield* convert(first.id, 3, 39_498);
            const second = yield* seedPart(card.id, 'Щомісячний платіж ФОП Якименко', 13_166, new Date(2025, 8, 12, 10));
            yield* seedPart(card.id, 'Rozetka', 13_166, new Date(2025, 8, 12, 11));

            yield* runPostSync();

            expect(yield* fetchAttachedTransactionIds(accountId)).toEqual([first.id, second.id]);
            expect((yield* fetchDebtProgress(accountId)).outstandingAmount).toBe(toMicroUnits(13_166));
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        ...[
            {
                scenario: 'same-month purchase',
                firstAt: new Date(2026, 0, 28, 10),
                purchaseAt: new Date(2026, 0, 28, 11),
                monthlyAt: new Date(2026, 1, 28, 10)
            },
            {
                scenario: 'older purchase',
                firstAt: new Date(2026, 0, 28, 10),
                purchaseAt: new Date(2025, 11, 28, 11),
                monthlyAt: new Date(2026, 1, 28, 10)
            },
            {
                scenario: 'late month-end payment',
                firstAt: new Date(2026, 0, 31, 10),
                purchaseAt: new Date(2026, 0, 31, 11),
                monthlyAt: new Date(2026, 2, 1, 10)
            },
            {
                scenario: 'early month-start payment',
                firstAt: new Date(2026, 0, 1, 10),
                purchaseAt: new Date(2026, 0, 1, 11),
                monthlyAt: new Date(2026, 0, 30, 10)
            }
        ].flatMap(scenario => [false, true].map(duringConversion => ({ ...scenario, duringConversion }))),
        {
            scenario: 'earlier monthly payment',
            firstAt: new Date(2026, 2, 28, 10),
            purchaseAt: new Date(2026, 0, 28, 11),
            monthlyAt: new Date(2026, 1, 28, 10),
            duringConversion: true
        }
    ])(
        'leaves an unrelated monthly part unlinked before its plan exists ($scenario, duringConversion=$duringConversion)',
        ({ firstAt, purchaseAt, monthlyAt, duringConversion }) =>
            Effect.gen(function* () {
                const card = yield* seedBankSyncAccount('Black', ExternalSourceEnum.MONOBANK, 'UA-unconverted-plan');
                const first = yield* seedPart(card.id, 'Платіж Camera Store', 100, firstAt);
                yield* seedPart(card.id, 'Платіж Other Store', 100, purchaseAt);
                const seedMonthlyPart = seedPart(card.id, 'Щомісячний платіж Other Store', 100, monthlyAt);

                if (duringConversion) {
                    yield* seedMonthlyPart;
                }

                const { accountId } = yield* convert(first.id, 3, 300);

                if (!duringConversion) {
                    yield* seedMonthlyPart;
                }

                yield* (yield* AccountBalanceIncrementalService).updateBalancesByAccountIds([card.id]);
                yield* runPostSync();

                expect((yield* fetchDebtProgress(accountId)).paidAmount).toBe(toMicroUnits(100));
                expect((yield* fetchDebtProgress(accountId)).outstandingAmount).toBe(toMicroUnits(200));
                expect(yield* fetchAttachedTransactionIds(accountId)).toEqual([first.id]);
            }).pipe(Effect.provide(TestLayer))
    );

    it.effect('leaves the monthly part of an unconverted split purchase unlinked', () =>
        Effect.gen(function* () {
            const card = yield* seedBankSyncAccount('Black', ExternalSourceEnum.MONOBANK, 'UA-unconverted-split-plan');
            const first = yield* seedPart(card.id, 'Платіж Camera Store', 100, new Date(2026, 0, 28, 10));

            yield* seed.manualExpense({
                accountId: card.id,
                title: 'Платіж Other Store',
                amount: toMicroUnits(120),
                operatedAt: new Date(2026, 0, 28, 11),
                externalSource: ExternalSourceEnum.MONOBANK,
                entries: [
                    { amount: toMicroUnits(100), categoryId: null },
                    { amount: toMicroUnits(20), categoryId: null }
                ]
            });

            const { accountId } = yield* convert(first.id, 3, 300);

            yield* seedPart(card.id, 'Щомісячний платіж Other Store', 100, new Date(2026, 1, 28, 10));
            yield* (yield* AccountBalanceIncrementalService).updateBalancesByAccountIds([card.id]);
            yield* runPostSync();

            expect(yield* fetchAttachedTransactionIds(accountId)).toEqual([first.id]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('attaches an early payoff after the latest monthly installment', () =>
        Effect.gen(function* () {
            const { card, first, second } = yield* seedMonthlyPayoffParts('UA-early-payoff', 'Tech Shop');
            const payoff = yield* seedPart(card.id, 'Дострокове погашення Tech Shop', 100, new Date(2026, 2, 30, 17, 54));
            const { accountId } = yield* convertAndSyncPayoffPlan(first.id);

            expect(yield* fetchAttachedTransactionIds(accountId)).toEqual([first.id, second.id, payoff.id]);
            expect((yield* fetchDebtProgress(accountId)).outstandingAmount).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        { iban: 'UA-payoff-before-monthly', payoffAt: new Date(2026, 1, 15, 12) },
        { iban: 'UA-payoff-after-monthly', payoffAt: new Date(2026, 2, 15, 12) }
    ])('prioritizes a full payoff over a marked monthly part when $iban', ({ iban, payoffAt }) =>
        Effect.gen(function* () {
            const { card, first, payoff } = yield* seedPlanWithPayoff(iban, 200, payoffAt);
            yield* seedPart(card.id, 'Щомісячний платіж Tech Shop', 100, new Date(2026, 1, 28, 10));
            yield* (yield* AccountBalanceIncrementalService).updateBalancesByAccountIds([card.id]);
            const { accountId } = yield* convert(first.id, 3, 300);

            expect(yield* fetchAttachedTransactionIds(accountId)).toEqual([first.id, payoff.id]);
            expect((yield* fetchDebtProgress(accountId)).outstandingAmount).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('ignores a partial early payoff', () =>
        Effect.gen(function* () {
            const { card, first } = yield* seedPlanWithPayoff('UA-partial-payoff', 100, new Date(2026, 1, 15, 12));
            yield* (yield* AccountBalanceIncrementalService).updateBalancesByAccountIds([card.id]);
            const { accountId } = yield* convert(first.id, 3, 300);

            expect((yield* fetchDebtProgress(accountId)).outstandingAmount).toBe(toMicroUnits(200));
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        { iban: 'UA-purchase-after-payoff', purchaseAmount: 100, payoffAt: new Date(2026, 1, 15, 12) },
        { iban: 'UA-purchase-before-payoff', purchaseAmount: 200, payoffAt: new Date(2026, 2, 15, 12) }
    ])('keeps a same-merchant purchase independent when $iban is converted', ({ iban, purchaseAmount, payoffAt }) =>
        Effect.gen(function* () {
            const { card, first, payoff } = yield* seedPlanWithPayoff(iban, 200, payoffAt);
            const purchase = yield* seedPart(card.id, 'Платіж Tech Shop', purchaseAmount, new Date(2026, 1, 28, 10));
            yield* (yield* AccountBalanceIncrementalService).updateBalancesByAccountIds([card.id]);
            const firstPlan = yield* convert(first.id, 3, 300);
            const installmentPlanService = yield* InstallmentPlanService;
            const transactionDebtSettlementService = yield* TransactionDebtSettlementService;

            yield* installmentPlanService.attachDueParts();
            yield* runPostSync();
            yield* transactionDebtSettlementService.resyncInTransaction(first.id);
            yield* transactionDebtSettlementService.resyncInTransaction(payoff.id);
            yield* transactionDebtSettlementService.resyncInTransaction(purchase.id);
            yield* installmentPlanService.attachDueParts();

            expect(yield* fetchAttachedTransactionIds(firstPlan.accountId)).toEqual([first.id, payoff.id]);
            expect((yield* fetchDebtProgress(firstPlan.accountId)).outstandingAmount).toBe(0);

            const purchasePlan = yield* convert(purchase.id, 2, purchaseAmount * 2);

            yield* runPostSync();
            yield* installmentPlanService.attachDueParts();

            expect(yield* fetchAttachedTransactionIds(firstPlan.accountId)).toEqual([first.id, payoff.id]);
            expect(yield* fetchAttachedTransactionIds(purchasePlan.accountId)).toEqual([purchase.id]);
            expect((yield* fetchDebtProgress(purchasePlan.accountId)).outstandingAmount).toBe(toMicroUnits(purchaseAmount));
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        { title: 'attaches an early payoff before the final scheduled installment', payoffAt: new Date(2026, 2, 15, 12), isAttached: true },
        {
            title: 'attaches an early payoff within tolerance after the final scheduled installment',
            payoffAt: new Date(2026, 2, 31, 12),
            isAttached: true
        },
        {
            title: 'does not attach an early payoff after the final scheduled installment window',
            payoffAt: new Date(2026, 3, 1, 12),
            isAttached: false
        }
    ])('$title', ({ payoffAt, isAttached }) =>
        Effect.gen(function* () {
            const card = yield* seedBankSyncAccount('Black', ExternalSourceEnum.MONOBANK, 'UA-early-window');
            const first = yield* seedPart(card.id, 'Платіж Tech Shop', 100, new Date(2026, 0, 28, 10));
            const payoff = yield* seedPart(card.id, 'Дострокове погашення Tech Shop', 200, payoffAt);
            const { accountId } = yield* convertAndSyncPayoffPlan(first.id);
            const installmentPlanService = yield* InstallmentPlanService;

            yield* installmentPlanService.attachDueParts();
            yield* installmentPlanService.attachDueParts();

            expect(yield* fetchAttachedTransactionIds(accountId)).toEqual(isAttached ? [first.id, payoff.id] : [first.id]);
            expect((yield* fetchDebtProgress(accountId)).outstandingAmount).toBe(isAttached ? 0 : toMicroUnits(200));
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('closes a plan when the early payoff is one cent above the remaining amount', () =>
        Effect.gen(function* () {
            const { card, first, second } = yield* seedMonthlyPayoffParts('UA-early-rounding', 'Device Store');
            const payoff = yield* seedPart(card.id, 'Дострокове погашення Device Store', 100.01, new Date(2026, 2, 30, 17, 54));
            const { accountId } = yield* convertAndSyncPayoffPlan(first.id);

            const progress = yield* fetchDebtProgress(accountId);

            expect(yield* fetchAttachedTransactionIds(accountId)).toEqual([first.id, second.id, payoff.id]);
            expect(progress.outstandingAmount).toBe(0);
            expect(progress.overpaidAmount).toBe(toMicroUnits(0.01));
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        {
            title: 'does not attach an unrelated early payoff with the same remaining amount',
            iban: 'UA-early-unrelated',
            merchant: 'Camera Store',
            payoffMerchants: ['Other Store']
        },
        {
            title: 'does not attach an ambiguous early payoff',
            iban: 'UA-early-ambiguous',
            merchant: 'Phone Store',
            payoffMerchants: ['Phone Store', 'Phone Store']
        }
    ])('$title', ({ iban, merchant, payoffMerchants }) =>
        Effect.gen(function* () {
            const { card, first, second } = yield* seedMonthlyPayoffParts(iban, merchant);

            yield* Effect.forEach(payoffMerchants, (payoffMerchant, index) =>
                seedPart(card.id, `Дострокове погашення ${payoffMerchant}`, 100, new Date(2026, 2, 30, 17, 54 + index))
            );
            const { accountId } = yield* convertAndSyncPayoffPlan(first.id);

            expect(yield* fetchAttachedTransactionIds(accountId)).toEqual([first.id, second.id]);
            expect((yield* fetchDebtProgress(accountId)).outstandingAmount).toBe(toMicroUnits(100));
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('does not attach an early payoff when the monthly part is ambiguous', () =>
        Effect.gen(function* () {
            const card = yield* seedBankSyncAccount('Black', ExternalSourceEnum.MONOBANK, 'UA-monthly-ambiguous-payoff');
            const first = yield* seedPart(card.id, 'Платіж Audio Store', 100, new Date(2026, 1, 28, 23, 9));
            yield* seedPart(card.id, 'Щомісячний платіж Audio Store', 100, new Date(2026, 2, 28, 9, 13));
            yield* seedPart(card.id, 'Щомісячний платіж Audio Store', 100, new Date(2026, 2, 28, 9, 14));
            yield* seedPart(card.id, 'Дострокове погашення Audio Store', 200, new Date(2026, 2, 30, 17, 54));
            const { accountId } = yield* convertAndSyncPayoffPlan(first.id);

            expect(yield* fetchAttachedTransactionIds(accountId)).toEqual([first.id]);
            expect((yield* fetchDebtProgress(accountId)).outstandingAmount).toBe(toMicroUnits(200));
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each(
        [
            { title: 'early payoff', candidateTitle: 'Дострокове погашення Tech Shop', amount: 200, operatedAt: new Date(2026, 2, 15, 12) },
            { title: 'monthly part', candidateTitle: 'Щомісячний платіж Tech Shop', amount: 100, operatedAt: new Date(2026, 2, 28, 12) }
        ].flatMap(candidate => [
            { ...candidate, duringConversion: false },
            { ...candidate, duringConversion: true }
        ])
    )(
        'leaves $title unlinked across two eligible plans (duringConversion=$duringConversion)',
        ({ candidateTitle, amount, operatedAt, duringConversion }) =>
            Effect.gen(function* () {
                const card = yield* seedBankSyncAccount('Black', ExternalSourceEnum.MONOBANK, 'UA-cross-plan');
                const first = yield* seedPart(card.id, 'Платіж Tech Shop', 100, new Date(2026, 1, 28, 10));
                const firstPlan = yield* convert(first.id, 3, 300);
                const second = yield* seedPart(card.id, 'Платіж Tech Shop', 100, new Date(2026, 1, 28, 11));
                const seedCandidate = seedPart(card.id, candidateTitle, amount, operatedAt);

                if (duringConversion) {
                    yield* seedCandidate;
                }

                const secondPlan = yield* convert(second.id, 3, 300);

                if (!duringConversion) {
                    yield* seedCandidate;
                }

                expect(yield* fetchAttachedTransactionIds(firstPlan.accountId)).toEqual([first.id]);
                expect(yield* fetchAttachedTransactionIds(secondPlan.accountId)).toEqual([second.id]);
                const installmentPlanService = yield* InstallmentPlanService;
                const accountBalanceIncrementalService = yield* AccountBalanceIncrementalService;

                yield* accountBalanceIncrementalService.updateBalancesByAccountIds([card.id]);
                yield* runPostSync();
                yield* installmentPlanService.attachDueParts();
                yield* installmentPlanService.attachDueParts();

                expect(yield* fetchAttachedTransactionIds(firstPlan.accountId)).toEqual([first.id]);
                expect(yield* fetchAttachedTransactionIds(secondPlan.accountId)).toEqual([second.id]);
                expect((yield* fetchDebtProgress(firstPlan.accountId)).outstandingAmount).toBe(toMicroUnits(200));
                expect((yield* fetchDebtProgress(secondPlan.accountId)).outstandingAmount).toBe(toMicroUnits(200));
            }).pipe(Effect.provide(TestLayer))
    );

    it.effect('cancels the COMFY plan when its first part is refunded', () =>
        Effect.gen(function* () {
            const card = yield* seedBankSyncAccount('Black', ExternalSourceEnum.MONOBANK, 'UA-comfy');
            const { expense } = yield* seed.refundedExpense({
                accountId: card.id,
                title: 'Платіж COMFY',
                expenseAmount: toMicroUnits(8_378.4),
                refundAmounts: [toMicroUnits(8_378.4)],
                expenseOperatedAt: new Date(2026, 7, 4, 12)
            });
            const { accountId } = yield* convert(expense.id, 3, 25_135.2);

            yield* syncAndExpectPaidOff(accountId);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('does not attach an off-amount part', () =>
        Effect.gen(function* () {
            const card = yield* seedBankSyncAccount('Black', ExternalSourceEnum.MONOBANK, 'UA-off');
            const first = yield* seedPart(card.id, 'Платіж itbox.ua', 28_058.33, new Date(2026, 7, 12, 10));
            yield* seedPart(card.id, 'Щомісячний платіж itbox.ua', 28_000, new Date(2026, 8, 12, 9));
            const { accountId } = yield* convert(first.id, 3, 84_175);

            expect(yield* fetchAttachedTransactionIds(accountId)).toEqual([first.id]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('edits the total and payment count of a converted plan without touching its attached parts', () =>
        Effect.gen(function* () {
            const card = yield* seedBankSyncAccount('Black', ExternalSourceEnum.MONOBANK, 'UA-edit');
            const first = yield* seedPart(card.id, 'Платіж itbox.ua', 28_058.33, new Date(2026, 7, 12, 10));
            const second = yield* seedPart(card.id, 'Щомісячний платіж itbox.ua', 28_058.34, new Date(2026, 8, 12, 9));
            const { accountId } = yield* convert(first.id, 3, 84_175);
            const closeEventsBefore = yield* fetchDebtEventAmounts(accountId, DebtEventDirectionEnum.CLOSE);
            const debtAccountService = yield* DebtAccountService;

            yield* debtAccountService.updateDebtById(accountId, { title: 'Plan', targetBalance: 112_233.32, installmentCount: 4 });

            const installmentPlanRepository = yield* InstallmentPlanRepository;
            const schedule = yield* installmentPlanRepository.getSchedule(accountId);

            expect(yield* fetchDebtEventAmounts(accountId, DebtEventDirectionEnum.CLOSE)).toEqual(closeEventsBefore);
            expect(yield* fetchAttachedTransactionIds(accountId)).toEqual([first.id, second.id]);
            expect(yield* fetchDebtEventAmounts(accountId, DebtEventDirectionEnum.OPEN)).toEqual([
                { source: DebtEventSourceEnum.MANUAL, amount: toMicroUnits(112_233.32) }
            ]);
            expect(schedule?.installmentCount).toBe(4);
            expect(schedule?.paidCount).toBe(2);
            expect(schedule?.totalAmount).toBe(toMicroUnits(112_233.32));
            expect(schedule?.remainingAmount).toBe(toMicroUnits(56_116.65));
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('converting a later part walks back to the earlier part and anchors the schedule on it', () =>
        Effect.gen(function* () {
            const card = yield* seedBankSyncAccount('Black', ExternalSourceEnum.MONOBANK, 'UA-backward');
            const first = yield* seedPart(card.id, 'Платіж itbox.ua', 28_058.33, new Date(2026, 7, 12, 10));
            const second = yield* seedPart(card.id, 'Щомісячний платіж itbox.ua', 28_058.34, new Date(2026, 8, 12, 9));
            const { accountId, schedule } = yield* convertWithSchedule(second.id, 3, 84_175);

            expect(yield* fetchAttachedTransactionIds(accountId)).toEqual([first.id, second.id]);
            expect(schedule?.paidCount).toBe(2);
            expect(schedule?.nextDueAt?.getMonth()).toBe(9);
            expect(schedule?.nextDueAt?.getDate()).toBe(12);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('stops walking back when an earlier month has two matching parts', () =>
        Effect.gen(function* () {
            const card = yield* seedBankSyncAccount('Black', ExternalSourceEnum.MONOBANK, 'UA-ambiguous');
            yield* seedPart(card.id, 'Платіж itbox.ua', 28_058.33, new Date(2026, 7, 12, 10));
            yield* seedPart(card.id, 'Платіж itbox.ua', 28_058.33, new Date(2026, 7, 13, 10));
            const second = yield* seedPart(card.id, 'Щомісячний платіж itbox.ua', 28_058.34, new Date(2026, 8, 12, 9));
            const { accountId } = yield* convert(second.id, 3, 84_175);

            expect(yield* fetchAttachedTransactionIds(accountId)).toEqual([second.id]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('walks back from a month-end part across an earlier time of day', () =>
        Effect.gen(function* () {
            const card = yield* seedBankSyncAccount('Black', ExternalSourceEnum.MONOBANK, 'UA-month-end');
            const first = yield* seedPart(card.id, 'Платіж itbox.ua', 28_058.33, new Date(2026, 0, 31, 10));
            const second = yield* seedPart(card.id, 'Щомісячний платіж itbox.ua', 28_058.33, new Date(2026, 1, 28, 9));
            const { accountId } = yield* convert(second.id, 3, 84_175);

            expect(yield* fetchAttachedTransactionIds(accountId)).toEqual([first.id, second.id]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('walks back from a month-end part to earlier parts paid on different days', () =>
        Effect.gen(function* () {
            const card = yield* seedBankSyncAccount('Black', ExternalSourceEnum.MONOBANK, 'UA-anchor');
            const first = yield* seedPart(card.id, 'Платіж itbox.ua', 28_058.33, new Date(2026, 0, 31, 10));
            const second = yield* seedPart(card.id, 'Щомісячний платіж itbox.ua', 28_058.33, new Date(2026, 1, 25, 9));
            const third = yield* seedPart(card.id, 'Щомісячний платіж itbox.ua', 28_058.33, new Date(2026, 2, 31, 9));
            const { accountId, schedule } = yield* convertWithSchedule(third.id, 3, 84_174.99);

            expect(yield* fetchAttachedTransactionIds(accountId)).toEqual([first.id, second.id, third.id]);
            expect(schedule?.paidCount).toBe(3);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('attaches only same-title parts to a manual plan', () =>
        Effect.gen(function* () {
            const cash = yield* seedBankSyncAccount('Cash', null, 'UA-manual');
            const first = yield* seed.manualExpense({
                accountId: cash.id,
                title: 'Laptop',
                amount: toMicroUnits(500),
                operatedAt: new Date(2026, 0, 12, 10)
            });
            const { accountId } = yield* convert(first.id, 3, 1_500);
            const second = yield* seed.manualExpense({
                accountId: cash.id,
                title: '  laptop ',
                amount: toMicroUnits(500),
                operatedAt: new Date(2026, 1, 12, 10)
            });
            yield* seed.manualExpense({
                accountId: cash.id,
                title: 'Groceries',
                amount: toMicroUnits(500),
                operatedAt: new Date(2026, 1, 12, 11)
            });

            yield* runPostSync();

            expect(yield* fetchAttachedTransactionIds(accountId)).toEqual([first.id, second.id]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps the manual event dates when the plan settings are edited', () =>
        Effect.gen(function* () {
            const card = yield* seedBankSyncAccount('Black', ExternalSourceEnum.MONOBANK, 'UA-rename');
            const first = yield* seedPart(card.id, 'Платіж itbox.ua', 28_058.33, new Date(2026, 7, 12, 10));
            const { accountId } = yield* convert(first.id, 3, 84_175);
            const datesBefore = yield* fetchManualDebtEventDates(accountId);
            const debtAccountService = yield* DebtAccountService;

            yield* debtAccountService.updateDebtById(accountId, { title: 'Renamed plan' });
            yield* debtAccountService.updateDebtById(accountId, { targetBalance: 90_000 });

            expect(yield* fetchManualDebtEventDates(accountId)).toEqual(datesBefore);
        }).pipe(Effect.provide(TestLayer))
    );

    describe('flexible non-Monobank parts', () => {
        const seedLaptop = (accountId: number, amount: number, operatedAt: Date, title = 'Laptop') =>
            seed.manualExpense({ accountId, title, amount: toMicroUnits(amount), operatedAt });

        it.effect('converts the third of six parts and attaches the parts before and after it', () =>
            Effect.gen(function* () {
                const cash = yield* seedBankSyncAccount('Cash', null, 'UA-flex-middle');
                const parts = yield* Effect.forEach([0, 1, 2, 3, 4, 5], month => seedLaptop(cash.id, 1_000, new Date(2026, month, 12, 10)));
                const { accountId, schedule } = yield* convertWithSchedule(parts[2].id, 6, 6_000);

                expect((yield* fetchAttachedTransactionIds(accountId)).toSorted((left, right) => left - right)).toEqual(
                    parts.map(part => part.id)
                );
                expect(schedule?.paidCount).toBe(6);
                expect(schedule?.remainingAmount).toBe(0);
            }).pipe(Effect.provide(TestLayer))
        );

        it.effect('attaches two payments in the same month and keeps the next due date monthly', () =>
            Effect.gen(function* () {
                const cash = yield* seedBankSyncAccount('Cash', null, 'UA-flex-twice');
                const first = yield* seedLaptop(cash.id, 1_000, new Date(2026, 0, 12, 10));
                const second = yield* seedLaptop(cash.id, 1_000, new Date(2026, 1, 12, 10));
                const third = yield* seedLaptop(cash.id, 1_000, new Date(2026, 1, 20, 10));
                const { accountId, schedule } = yield* convertWithSchedule(first.id, 6, 6_000);

                expect(yield* fetchAttachedTransactionIds(accountId)).toEqual([first.id, second.id, third.id]);
                expect(schedule?.paidCount).toBe(3);
                expect(schedule?.nextDueAt?.getMonth()).toBe(2);
                expect(schedule?.nextDueAt?.getDate()).toBe(12);
            }).pipe(Effect.provide(TestLayer))
        );

        it.effect('counts a double payment as two paid parts', () =>
            Effect.gen(function* () {
                const cash = yield* seedBankSyncAccount('Cash', null, 'UA-flex-double');
                const first = yield* seedLaptop(cash.id, 1_000, new Date(2026, 0, 12, 10));
                const double = yield* seedLaptop(cash.id, 2_000, new Date(2026, 1, 12, 10));
                const { accountId, schedule } = yield* convertWithSchedule(first.id, 6, 6_000);

                expect(yield* fetchAttachedTransactionIds(accountId)).toEqual([first.id, double.id]);
                expect(schedule?.paidCount).toBe(3);
                expect(schedule?.nextAmount).toBe(toMicroUnits(1_000));
            }).pipe(Effect.provide(TestLayer))
        );

        it.effect('does not stop the walk back at a month without a payment', () =>
            Effect.gen(function* () {
                const cash = yield* seedBankSyncAccount('Cash', null, 'UA-flex-gap');
                const first = yield* seedLaptop(cash.id, 1_000, new Date(2026, 0, 12, 10));
                const third = yield* seedLaptop(cash.id, 1_000, new Date(2026, 2, 12, 10));
                const { accountId } = yield* convert(third.id, 6, 6_000);

                expect((yield* fetchAttachedTransactionIds(accountId)).toSorted((left, right) => left - right)).toEqual([
                    first.id,
                    third.id
                ]);
            }).pipe(Effect.provide(TestLayer))
        );

        it.effect('ignores odd amounts and expenses with a different title', () =>
            Effect.gen(function* () {
                const cash = yield* seedBankSyncAccount('Cash', null, 'UA-flex-ignored');
                const first = yield* seedLaptop(cash.id, 1_000, new Date(2026, 0, 12, 10));

                yield* seedLaptop(cash.id, 350, new Date(2026, 1, 12, 10));
                yield* seedLaptop(cash.id, 1_000, new Date(2026, 1, 12, 11), 'Groceries');

                const { accountId } = yield* convert(first.id, 6, 6_000);

                yield* runPostSync();

                expect(yield* fetchAttachedTransactionIds(accountId)).toEqual([first.id]);
            }).pipe(Effect.provide(TestLayer))
        );

        it.effect('keeps attaching parts after a part paid well before its due date', () =>
            Effect.gen(function* () {
                const cash = yield* seedBankSyncAccount('Cash', null, 'UA-flex-early');
                const first = yield* seedLaptop(cash.id, 1_000, new Date(2026, 0, 12, 10));
                const early = yield* seedLaptop(cash.id, 1_000, new Date(2026, 1, 5, 10));
                const { accountId, schedule } = yield* convertWithSchedule(first.id, 6, 6_000);

                expect(schedule?.nextDueAt?.getMonth()).toBe(2);
                expect(schedule?.nextDueAt?.getDate()).toBe(12);

                const onTime = yield* seedLaptop(cash.id, 1_000, new Date(2026, 2, 12, 10));

                yield* runPostSync();

                expect(yield* fetchAttachedTransactionIds(accountId)).toEqual([first.id, early.id, onTime.id]);
            }).pipe(Effect.provide(TestLayer))
        );

        it.effect('never attaches a payment that would exceed the total', () =>
            Effect.gen(function* () {
                const cash = yield* seedBankSyncAccount('Cash', null, 'UA-flex-cap');
                const first = yield* seedLaptop(cash.id, 1_000, new Date(2026, 0, 12, 10));
                const middle = yield* Effect.forEach([1, 2, 3, 4], month => seedLaptop(cash.id, 1_000, new Date(2026, month, 12, 10)));

                yield* seedLaptop(cash.id, 2_000, new Date(2026, 5, 12, 10));

                const exact = yield* seedLaptop(cash.id, 1_000, new Date(2026, 5, 14, 10));
                const { accountId } = yield* convert(first.id, 6, 6_000);

                expect(yield* fetchAttachedTransactionIds(accountId)).toEqual([first.id, ...middle.map(part => part.id), exact.id]);
                expect((yield* fetchDebtProgress(accountId)).outstandingAmount).toBe(0);
            }).pipe(Effect.provide(TestLayer))
        );

        it.effect('converts an untitled cash expense without linking other untitled expenses', () =>
            Effect.gen(function* () {
                const cash = yield* seedBankSyncAccount('Cash', null, 'UA-flex-untitled');

                yield* seedLaptop(cash.id, 84, new Date(2026, 9, 12, 10), '');
                yield* seed.manualExpense({
                    accountId: cash.id,
                    amount: toMicroUnits(100),
                    operatedAt: new Date(2026, 10, 1, 10),
                    entries: [
                        { amount: toMicroUnits(84), categoryId: null },
                        { amount: toMicroUnits(16), categoryId: null }
                    ]
                });

                const first = yield* seedLaptop(cash.id, 84, new Date(2026, 10, 12, 10), '');

                yield* seedLaptop(cash.id, 84, new Date(2026, 11, 12, 10), '');

                const { accountId } = yield* convert(first.id, 12, 1_008);

                expect(yield* fetchAttachedTransactionIds(accountId)).toEqual([first.id]);
            }).pipe(Effect.provide(TestLayer))
        );

        it.effect('skips a split expense that only partly matches the payment', () =>
            Effect.gen(function* () {
                const cash = yield* seedBankSyncAccount('Cash', null, 'UA-flex-split');

                yield* seed.manualExpense({
                    accountId: cash.id,
                    title: 'Laptop',
                    amount: toMicroUnits(1_100),
                    operatedAt: new Date(2026, 0, 12, 10),
                    entries: [
                        { amount: toMicroUnits(1_000), categoryId: null },
                        { amount: toMicroUnits(100), categoryId: null }
                    ]
                });

                const second = yield* seedLaptop(cash.id, 1_000, new Date(2026, 1, 12, 10));
                const { accountId } = yield* convert(second.id, 6, 6_000);

                expect(yield* fetchAttachedTransactionIds(accountId)).toEqual([second.id]);
            }).pipe(Effect.provide(TestLayer))
        );
    });

    it.effect('reverts a plan back to standalone expenses and removes the plan account', () =>
        Effect.gen(function* () {
            const cash = yield* seedBankSyncAccount('Cash', null, 'UA-revert');
            const first = yield* seed.manualExpense({
                accountId: cash.id,
                title: 'Laptop',
                amount: toMicroUnits(500),
                operatedAt: new Date(2026, 0, 12, 10)
            });
            const second = yield* seed.manualExpense({
                accountId: cash.id,
                title: 'Laptop',
                amount: toMicroUnits(500),
                operatedAt: new Date(2026, 1, 12, 10)
            });
            const categories = yield* testDb.select({ id: CategoryEntityTable.id }).from(CategoryEntityTable);
            const [userCategory, aiCategory] = categories.map(category => category.id);
            const accountRepository = yield* AccountRepository;
            const transactionRepository = yield* TransactionRepository;
            const installmentPlanService = yield* InstallmentPlanService;
            const sourceBalanceBefore = yield* fetchAccountBalance(cash.id);

            yield* setEntryCategory(first.id, userCategory, CategorySourceEnum.USER);
            yield* setEntryCategory(second.id, aiCategory, CategorySourceEnum.AI);

            const { accountId } = yield* convert(first.id, 3, 1_500);

            expect(yield* fetchAttachedTransactionIds(accountId)).toEqual([first.id, second.id]);
            expect(yield* fetchEntryCategory(first.id)).toEqual({
                categoryId: userCategory,
                categorySource: CategorySourceEnum.USER
            });
            expect(yield* fetchEntryCategory(second.id)).toEqual({
                categoryId: userCategory,
                categorySource: CategorySourceEnum.DEBT_SETTLEMENT
            });

            yield* installmentPlanService.revertExpense(accountId);
            yield* installmentPlanService.revertExpense(accountId);

            expect(yield* fetchDebtEventsForPlan(accountId)).toEqual([]);
            expect(yield* fetchAttachedTransactionIds(accountId)).toEqual([]);
            expect(yield* accountRepository.findByIdIncludingArchived(accountId)).toBeUndefined();

            const transactions = yield* transactionRepository.findByIds([first.id, second.id]);

            expect(transactions).toHaveLength(2);
            expect(transactions.every(transaction => transaction.type === TransactionTypeEnum.EXPENSE)).toBe(true);
            expect(yield* fetchEntryCategory(first.id)).toEqual({
                categoryId: userCategory,
                categorySource: CategorySourceEnum.USER
            });
            expect(yield* fetchEntryCategory(second.id)).toEqual({
                categoryId: null,
                categorySource: CategorySourceEnum.USER
            });
            expect(yield* fetchAccountBalance(cash.id)).toBe(sourceBalanceBefore);

            yield* installmentPlanService.revertExpense(cash.id);

            expect((yield* accountRepository.findByIdIncludingArchived(cash.id))?.id).toBe(cash.id);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('batches installment schedules across multiple accounts identically to single-account getSchedule', () =>
        Effect.gen(function* () {
            const accountRepository = yield* AccountRepository;
            const installmentPlanRepository = yield* InstallmentPlanRepository;
            const card = yield* seedBankSyncAccount('Black', ExternalSourceEnum.MONOBANK, 'UA-BATCH-1');
            const first = yield* seedPart(card.id, 'Платіж Alpha', 100, new Date(2026, 0, 15, 10));
            const second = yield* seedPart(card.id, 'Платіж Beta', 200, new Date(2026, 1, 10, 12));
            const planA = yield* convert(first.id, 4, 400);
            const planB = yield* convert(second.id, 2, 400);
            const accounts = yield* accountRepository.getAllActiveAccounts;

            const [batched, scheduleA, scheduleB] = yield* Effect.all([
                installmentPlanRepository.getSchedulesForAccounts(accounts),
                installmentPlanRepository.getSchedule(planA.accountId),
                installmentPlanRepository.getSchedule(planB.accountId)
            ]);

            expect(batched.get(planA.accountId)).toEqual(scheduleA);
            expect(batched.get(planB.accountId)).toEqual(scheduleB);
            expect(batched.has(card.id)).toBe(false);
            expect((yield* installmentPlanRepository.getSchedulesForAccounts([])).size).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );
});
