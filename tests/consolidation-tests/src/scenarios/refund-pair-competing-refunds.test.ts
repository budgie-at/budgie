import { RefundPairRepository } from '@budgie/consolidation';
import { convertToMicroUnits, PRECISION } from '@budgie/contracts';
import { expect, layer } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { expectRefundOutcome } from '../harness/expect-refund-outcome';
import { REJECTED_PAYMENT_PRINCIPAL_TITLE } from '../harness/rejected-payment-fixture';
import { runConsolidation } from '../harness/run-consolidation';
import { seedExpenseWithoutRefund } from '../harness/seed-expense-without-refund';
import { seedTitledTransaction } from '../harness/seed-titled-transaction';
import { testQueryService, testSeedService, TestLayer } from '../harness/test-context';

import type { RefundCandidateBaseInterface, RefundCandidateInterface } from '@budgie/contracts';

const COMPETING_YEAR = 2026;

const GLOVO_TITLE = 'GLOVO';
const GLOVO_AMOUNT_UAH = 500;
const GLOVO_AMOUNT = GLOVO_AMOUNT_UAH * PRECISION;
const GLOVO_EXPENSE_OPERATED_AT = new Date(COMPETING_YEAR, 2, 10, 9, 0, 0);
const GLOVO_REFUND_DELAY_SECONDS = 2 * 60 * 60;

const STARBUCKS_TITLE = 'STARBUCKS #1234';
const STARBUCKS_EXPENSE_AMOUNT_UAH = 120;
const STARBUCKS_EXPENSE_AMOUNT = STARBUCKS_EXPENSE_AMOUNT_UAH * PRECISION;
const STARBUCKS_FIRST_REFUND_AMOUNT_UAH = 40;
const STARBUCKS_FIRST_REFUND_AMOUNT = STARBUCKS_FIRST_REFUND_AMOUNT_UAH * PRECISION;
const STARBUCKS_SECOND_REFUND_AMOUNT_UAH = 30;
const STARBUCKS_SECOND_REFUND_AMOUNT = STARBUCKS_SECOND_REFUND_AMOUNT_UAH * PRECISION;
const STARBUCKS_OVERFLOW_REFUND_AMOUNT_UAH = 60;
const STARBUCKS_OVERFLOW_REFUND_AMOUNT = STARBUCKS_OVERFLOW_REFUND_AMOUNT_UAH * PRECISION;
const STARBUCKS_EXPENSE_OPERATED_AT = new Date(COMPETING_YEAR, 3, 4, 8, 0, 0);
const STARBUCKS_REFUND_DELAY_SECONDS = 3 * 60 * 60;

const NETFLIX_TITLE = 'Netflix';
const NETFLIX_TARGET_AMOUNT_UAH = 50;
const NETFLIX_TARGET_AMOUNT = NETFLIX_TARGET_AMOUNT_UAH * PRECISION;
const NETFLIX_TWIN_EXPENSE_OPERATED_AT = new Date(COMPETING_YEAR, 3, 11, 6, 0, 0);
const NETFLIX_TARGET_EXPENSE_OPERATED_AT = new Date(COMPETING_YEAR, 4, 6, 18, 0, 0);
const NETFLIX_REFUND_DELAY_SECONDS = 3 * 24 * 60 * 60;

const ROZETKA_TITLE = 'ROZETKA';
const ROZETKA_EXPENSE_AMOUNT_UAH = 500;
const ROZETKA_EXPENSE_AMOUNT = ROZETKA_EXPENSE_AMOUNT_UAH * PRECISION;
const ROZETKA_PARTIAL_REFUND_AMOUNT_UAH = 200;
const ROZETKA_PARTIAL_REFUND_AMOUNT = ROZETKA_PARTIAL_REFUND_AMOUNT_UAH * PRECISION;
const ROZETKA_EXPENSE_OPERATED_AT = new Date(COMPETING_YEAR, 5, 8, 9, 0, 0);
const ROZETKA_REFUND_DELAY_SECONDS = 4 * 60 * 60;

const COMFY_TITLE = 'COMFY';
const COMFY_EXPENSE_AMOUNT_UAH = 900;
const COMFY_EXPENSE_AMOUNT = COMFY_EXPENSE_AMOUNT_UAH * PRECISION;
const COMFY_LARGER_REFUND_AMOUNT_UAH = 500;
const COMFY_LARGER_REFUND_AMOUNT = COMFY_LARGER_REFUND_AMOUNT_UAH * PRECISION;
const COMFY_SMALLER_REFUND_AMOUNT_UAH = 400;
const COMFY_SMALLER_REFUND_AMOUNT = COMFY_SMALLER_REFUND_AMOUNT_UAH * PRECISION;
const COMFY_EXPENSE_OPERATED_AT = new Date(COMPETING_YEAR, 5, 20, 9, 0, 0);
const COMFY_REFUND_DELAY_SECONDS = 4 * 60 * 60;

const DAY_MILLISECONDS = 24 * 60 * 60 * 1000;
const WINDOW_TITLE = 'Uber';
const WINDOW_CHARGE_AMOUNT = convertToMicroUnits(100);
const WINDOW_REFUND_AMOUNT = convertToMicroUnits(60);
const WINDOW_LARGE_CHARGE_AMOUNT = convertToMicroUnits(200);
const WINDOW_SMALL_CHARGE_AMOUNT = convertToMicroUnits(60);
const WINDOW_SMALL_REFUND_AMOUNT = convertToMicroUnits(40);
const WINDOW_BASE_OPERATED_AT = new Date(COMPETING_YEAR, 6, 1, 10, 0, 0);

const seedExactTitleRefunds = Effect.fnUntraced(function* (input: {
    readonly expenseAmount: number;
    readonly expenseOperatedAt: Date;
    readonly externalIdPrefix: string;
    readonly refundAmounts: readonly number[];
    readonly refundDelaySeconds: number;
    readonly title: string;
}) {
    const refundPairRepository = yield* RefundPairRepository;
    const account = yield* testSeedService.account({ externalId: 'mono-card' });
    const { expense, refunds } = yield* testSeedService.refundedExpense({ ...input, accountId: account.id });

    return {
        expense,
        refunds,
        autoCandidates: yield* refundPairRepository.findCandidates(),
        reviewCandidates: yield* refundPairRepository.findReviewCandidates()
    };
});

const expectSoleGroup = (candidates: readonly RefundCandidateBaseInterface[], expected: Partial<RefundCandidateInterface>): void => {
    expect(candidates).toEqual([expect.objectContaining(expected)]);
};

layer(TestLayer)('consolidation/refund-pair-competing-refunds', it => {
    it.effect('auto-consolidates the mutual-best refund and surfaces the over-ceiling loser for review', () =>
        Effect.gen(function* () {
            const { autoCandidates, expense, refunds, reviewCandidates } = yield* seedExactTitleRefunds({
                title: GLOVO_TITLE,
                expenseAmount: GLOVO_AMOUNT,
                refundAmounts: [GLOVO_AMOUNT, GLOVO_AMOUNT],
                expenseOperatedAt: GLOVO_EXPENSE_OPERATED_AT,
                refundDelaySeconds: GLOVO_REFUND_DELAY_SECONDS,
                externalIdPrefix: 'glovo'
            });

            expectSoleGroup(autoCandidates, {
                confidenceBucket: 'AUTO_REFUND_EXACT_TITLE',
                expenseTransactionId: expense.id,
                refundIncomeTransactionIds: [refunds[0].id],
                refundsTotal: GLOVO_AMOUNT
            });
            expectSoleGroup(reviewCandidates, {
                confidenceBucket: 'AUTO_REFUND_EXACT_TITLE',
                expenseTransactionId: expense.id,
                refundIncomeTransactionIds: [refunds[1].id],
                refundsTotal: GLOVO_AMOUNT
            });

            const result = yield* runConsolidation();

            expect(result.consolidated).toBe(1);
            yield* expectRefundOutcome(
                expense.id,
                refunds.map(refund => refund.id),
                [expense.id, null]
            );
        })
    );

    it.effect('keeps absorbing unambiguous partial refunds up to the expense ceiling and reviews only the overflow', () =>
        Effect.gen(function* () {
            const { autoCandidates, expense, refunds, reviewCandidates } = yield* seedExactTitleRefunds({
                title: STARBUCKS_TITLE,
                expenseAmount: STARBUCKS_EXPENSE_AMOUNT,
                refundAmounts: [STARBUCKS_FIRST_REFUND_AMOUNT, STARBUCKS_SECOND_REFUND_AMOUNT, STARBUCKS_OVERFLOW_REFUND_AMOUNT],
                expenseOperatedAt: STARBUCKS_EXPENSE_OPERATED_AT,
                refundDelaySeconds: STARBUCKS_REFUND_DELAY_SECONDS,
                externalIdPrefix: 'starbucks'
            });

            expectSoleGroup(autoCandidates, {
                expenseTransactionId: expense.id,
                refundIncomeTransactionIds: [refunds[0].id, refunds[1].id],
                refundsTotal: STARBUCKS_FIRST_REFUND_AMOUNT + STARBUCKS_SECOND_REFUND_AMOUNT
            });
            expectSoleGroup(reviewCandidates, {
                expenseTransactionId: expense.id,
                refundIncomeTransactionIds: [refunds[2].id],
                refundsTotal: STARBUCKS_OVERFLOW_REFUND_AMOUNT
            });

            const result = yield* runConsolidation();

            expect(result.consolidated).toBe(1);
            expect((yield* testQueryService.fetchTransactionById(refunds[0].id)).consolidationParentTransactionId).toBe(expense.id);
            expect((yield* testQueryService.fetchTransactionById(refunds[1].id)).consolidationParentTransactionId).toBe(expense.id);
            expect((yield* testQueryService.fetchTransactionById(refunds[2].id)).consolidationParentTransactionId).toBeNull();
        })
    );
});

layer(TestLayer)('consolidation/refund-pair-competing-refunds expense fill ordering', it => {
    it.effect('fills the expense with its exact-amount refund and reviews the earlier partial that no longer fits', () =>
        Effect.gen(function* () {
            const { autoCandidates, expense, refunds, reviewCandidates } = yield* seedExactTitleRefunds({
                title: ROZETKA_TITLE,
                expenseAmount: ROZETKA_EXPENSE_AMOUNT,
                refundAmounts: [ROZETKA_PARTIAL_REFUND_AMOUNT, ROZETKA_EXPENSE_AMOUNT],
                expenseOperatedAt: ROZETKA_EXPENSE_OPERATED_AT,
                refundDelaySeconds: ROZETKA_REFUND_DELAY_SECONDS,
                externalIdPrefix: 'rozetka'
            });

            expectSoleGroup(autoCandidates, {
                expenseTransactionId: expense.id,
                refundIncomeTransactionIds: [refunds[1].id],
                refundsTotal: ROZETKA_EXPENSE_AMOUNT
            });
            expectSoleGroup(reviewCandidates, {
                expenseTransactionId: expense.id,
                refundIncomeTransactionIds: [refunds[0].id],
                refundsTotal: ROZETKA_PARTIAL_REFUND_AMOUNT
            });

            const result = yield* runConsolidation();

            expect(result.consolidated).toBe(1);
            yield* expectRefundOutcome(
                expense.id,
                refunds.map(refund => refund.id),
                [null, expense.id]
            );
        })
    );

    it.effect('still absorbs both partial refunds when their total fits the expense ceiling', () =>
        Effect.gen(function* () {
            const { autoCandidates, expense, refunds, reviewCandidates } = yield* seedExactTitleRefunds({
                title: COMFY_TITLE,
                expenseAmount: COMFY_EXPENSE_AMOUNT,
                refundAmounts: [COMFY_LARGER_REFUND_AMOUNT, COMFY_SMALLER_REFUND_AMOUNT],
                expenseOperatedAt: COMFY_EXPENSE_OPERATED_AT,
                refundDelaySeconds: COMFY_REFUND_DELAY_SECONDS,
                externalIdPrefix: 'comfy'
            });

            expectSoleGroup(autoCandidates, {
                expenseTransactionId: expense.id,
                refundIncomeTransactionIds: [refunds[0].id, refunds[1].id],
                refundsTotal: COMFY_EXPENSE_AMOUNT
            });
            expect(reviewCandidates).toHaveLength(0);

            const result = yield* runConsolidation();

            expect(result.consolidated).toBe(1);
            expect(
                (yield* Effect.forEach(refunds, refund => testQueryService.fetchTransactionById(refund.id))).map(
                    refund => refund.consolidationParentTransactionId
                )
            ).toEqual([expense.id, expense.id]);
        })
    );
});

layer(TestLayer)('consolidation/refund-pair-competing-refunds rejected best match', it => {
    it.effect('pairs the nearest exact-title refund and reviews the worse-ranked sole-candidate refund it displaces', () =>
        Effect.gen(function* () {
            const refundPairRepository = yield* RefundPairRepository;
            const account = yield* testSeedService.account({ externalId: 'mono-card' });

            yield* seedExpenseWithoutRefund({
                accountId: account.id,
                title: NETFLIX_TITLE,
                expenseAmount: NETFLIX_TARGET_AMOUNT,
                expenseOperatedAt: NETFLIX_TWIN_EXPENSE_OPERATED_AT,
                externalIdPrefix: 'netflix-twin'
            });
            const { expense: targetExpense, refunds } = yield* testSeedService.refundedExpense({
                accountId: account.id,
                title: NETFLIX_TITLE,
                expenseAmount: NETFLIX_TARGET_AMOUNT,
                refundAmounts: [NETFLIX_TARGET_AMOUNT, NETFLIX_TARGET_AMOUNT],
                refundTitles: [NETFLIX_TITLE, REJECTED_PAYMENT_PRINCIPAL_TITLE],
                expenseOperatedAt: NETFLIX_TARGET_EXPENSE_OPERATED_AT,
                refundDelaySeconds: NETFLIX_REFUND_DELAY_SECONDS,
                externalIdPrefix: 'netflix-target'
            });

            const autoCandidates = yield* refundPairRepository.findCandidates();
            const reviewCandidates = yield* refundPairRepository.findReviewCandidates();

            expectSoleGroup(autoCandidates, {
                confidenceBucket: 'AUTO_REFUND_EXACT_TITLE',
                expenseTransactionId: targetExpense.id,
                refundIncomeTransactionIds: [refunds[0].id]
            });
            expectSoleGroup(reviewCandidates, {
                confidenceBucket: 'AUTO_REFUND_REJECTED_PAYMENT_PRINCIPAL_TITLE',
                expenseTransactionId: targetExpense.id,
                refundIncomeTransactionIds: [refunds[1].id]
            });

            const result = yield* runConsolidation();

            expect(result.consolidated).toBe(1);
            yield* expectRefundOutcome(
                targetExpense.id,
                refunds.map(refund => refund.id),
                [targetExpense.id, null]
            );
        })
    );
});

const makeWindowSeed = Effect.fnUntraced(function* () {
    const account = yield* testSeedService.account({ externalId: 'mono-card' });

    return (externalId: string, dayOffset: number, amount: number, isRefund: boolean, title = WINDOW_TITLE) =>
        seedTitledTransaction({
            accountId: account.id,
            amount,
            externalId,
            isRefund,
            operatedAt: new Date(WINDOW_BASE_OPERATED_AT.getTime() + dayOffset * DAY_MILLISECONDS),
            title
        });
});

layer(TestLayer)('consolidation/refund-pair-competing-refunds constrained refund', it => {
    it.effect(
        'keeps the sole covering charge free for a window-constrained refund when the better-ranked refund has an equivalent alternative',
        () =>
            Effect.gen(function* () {
                const seed = yield* makeWindowSeed();

                const firstCharge = yield* seed('window-charge-0', 0, WINDOW_CHARGE_AMOUNT, false);
                const secondCharge = yield* seed('window-charge-1', 10, WINDOW_CHARGE_AMOUNT, false);
                const nearerRefund = yield* seed('window-refund-0', 20, WINDOW_REFUND_AMOUNT, true);
                const constrainedRefund = yield* seed('window-refund-1', 31, WINDOW_REFUND_AMOUNT, true);

                expect((yield* runConsolidation()).consolidated).toBe(2);
                expect((yield* testQueryService.fetchTransactionById(nearerRefund.id)).consolidationParentTransactionId).toBe(
                    firstCharge.id
                );
                expect((yield* testQueryService.fetchTransactionById(constrainedRefund.id)).consolidationParentTransactionId).toBe(
                    secondCharge.id
                );
            })
    );

    it.effect('keeps the sole free covering charge for a window-constrained refund whose larger charge an exact refund takes', () =>
        Effect.gen(function* () {
            const seed = yield* makeWindowSeed();

            const firstCharge = yield* seed('consumed-charge-0', 0, WINDOW_CHARGE_AMOUNT, false);
            const secondCharge = yield* seed('consumed-charge-1', 10, WINDOW_CHARGE_AMOUNT, false);
            const largeCharge = yield* seed('consumed-charge-2', 10, WINDOW_LARGE_CHARGE_AMOUNT, false);
            const exactRefund = yield* seed('consumed-refund-0', 15, WINDOW_LARGE_CHARGE_AMOUNT, true);
            const nearerRefund = yield* seed('consumed-refund-1', 20, WINDOW_REFUND_AMOUNT, true);
            const constrainedRefund = yield* seed('consumed-refund-2', 31, WINDOW_REFUND_AMOUNT, true);

            expect((yield* runConsolidation()).consolidated).toBe(3);
            expect(
                yield* Effect.forEach([exactRefund, nearerRefund, constrainedRefund], refund =>
                    Effect.map(
                        testQueryService.fetchTransactionById(refund.id),
                        transaction => transaction.consolidationParentTransactionId
                    )
                )
            ).toEqual([largeCharge.id, firstCharge.id, secondCharge.id]);
        })
    );

    it.effect('does not let a refund with an alternative charge take the only covering charge of a window-constrained refund', () =>
        Effect.gen(function* () {
            const seed = yield* makeWindowSeed();

            yield* seed('alternative-charge-0', 0, WINDOW_SMALL_CHARGE_AMOUNT, false);
            const largeCharge = yield* seed('alternative-charge-1', 3, WINDOW_CHARGE_AMOUNT, false);
            const sharedCharge = yield* seed('alternative-charge-2', 10, WINDOW_SMALL_CHARGE_AMOUNT, false);
            const exactRefund = yield* seed('alternative-refund-0', 20, WINDOW_REFUND_AMOUNT, true);
            const flexibleRefund = yield* seed('alternative-refund-1', 31, WINDOW_SMALL_REFUND_AMOUNT, true);
            const constrainedRefund = yield* seed('alternative-refund-2', 34, WINDOW_SMALL_REFUND_AMOUNT, true);

            expect((yield* runConsolidation()).consolidated).toBe(3);
            expect((yield* testQueryService.fetchTransactionById(flexibleRefund.id)).consolidationParentTransactionId).toBe(largeCharge.id);
            expect((yield* testQueryService.fetchTransactionById(constrainedRefund.id)).consolidationParentTransactionId).toBe(
                sharedCharge.id
            );
            expect((yield* testQueryService.fetchTransactionById(exactRefund.id)).consolidationParentTransactionId).not.toBeNull();
        })
    );

    it.effect('keeps enough capacity on the equivalent alternative for the refund the exception displaces', () =>
        Effect.gen(function* () {
            const seed = yield* makeWindowSeed();

            yield* seed('capacity-charge-a', 0, WINDOW_CHARGE_AMOUNT, false);
            yield* seed('capacity-charge-b', 10, WINDOW_CHARGE_AMOUNT, false);
            const refunds = [
                yield* seed('capacity-refund-0', 5, convertToMicroUnits(70), true),
                yield* seed('capacity-refund-1', 20, WINDOW_REFUND_AMOUNT, true),
                yield* seed('capacity-refund-2', 31, convertToMicroUnits(90), true),
                yield* seed('capacity-refund-3', 32, WINDOW_SMALL_REFUND_AMOUNT, true)
            ];

            yield* runConsolidation();
            expect(
                (yield* Effect.forEach(refunds, refund => testQueryService.fetchTransactionById(refund.id)))
                    .map(refund => refund.consolidationParentTransactionId)
                    .filter(isDefined)
            ).toHaveLength(3);
        })
    );

    it.effect('decides the rescue per independent merchant instead of once for every merchant', () =>
        Effect.gen(function* () {
            const seed = yield* makeWindowSeed();
            const competingTitle = 'Bolt';

            yield* seed('component-a-charge-0', 0, WINDOW_CHARGE_AMOUNT, false, competingTitle);
            yield* seed('component-a-charge-1', 10, WINDOW_CHARGE_AMOUNT, false, competingTitle);
            const refunds = [
                yield* seed('component-a-refund-0', 5, convertToMicroUnits(70), true, competingTitle),
                yield* seed('component-a-refund-1', 20, WINDOW_REFUND_AMOUNT, true, competingTitle),
                yield* seed('component-a-refund-2', 31, convertToMicroUnits(90), true, competingTitle),
                yield* seed('component-a-refund-3', 32, WINDOW_SMALL_REFUND_AMOUNT, true, competingTitle)
            ];

            for (const title of ['Lyft', 'Wolt']) {
                yield* seed(`component-${title}-charge-0`, -5, WINDOW_CHARGE_AMOUNT, false, title);
                yield* seed(`component-${title}-charge-1`, 5, WINDOW_CHARGE_AMOUNT, false, title);
                refunds.push(yield* seed(`component-${title}-refund-0`, 15, WINDOW_REFUND_AMOUNT, true, title));
                refunds.push(yield* seed(`component-${title}-refund-1`, 26, WINDOW_REFUND_AMOUNT, true, title));
            }

            yield* runConsolidation();

            const parents = (yield* Effect.forEach(refunds, refund => testQueryService.fetchTransactionById(refund.id))).map(
                refund => refund.consolidationParentTransactionId
            );

            expect(parents.slice(0, 4).filter(isDefined)).toHaveLength(3);
            expect(parents.slice(4).filter(isDefined)).toHaveLength(4);
        })
    );

    it.effect('keeps the sole free covering charge for a window-constrained refund whose larger charges exact twin refunds take', () =>
        Effect.gen(function* () {
            const seed = yield* makeWindowSeed();

            const firstCharge = yield* seed('twin-charge-0', 0, WINDOW_CHARGE_AMOUNT, false);
            const secondCharge = yield* seed('twin-charge-1', 10, WINDOW_CHARGE_AMOUNT, false);
            const largeCharges = [
                yield* seed('twin-charge-2', 11, WINDOW_LARGE_CHARGE_AMOUNT, false),
                yield* seed('twin-charge-3', 12, WINDOW_LARGE_CHARGE_AMOUNT, false)
            ];
            const twinRefunds = [
                yield* seed('twin-refund-0', 15, WINDOW_LARGE_CHARGE_AMOUNT, true),
                yield* seed('twin-refund-1', 16, WINDOW_LARGE_CHARGE_AMOUNT, true)
            ];
            const nearerRefund = yield* seed('twin-refund-2', 20, WINDOW_REFUND_AMOUNT, true);
            const constrainedRefund = yield* seed('twin-refund-3', 31, WINDOW_REFUND_AMOUNT, true);

            yield* runConsolidation();
            yield* runConsolidation();

            const parentOf = (refundId: number) =>
                Effect.map(testQueryService.fetchTransactionById(refundId), transaction => transaction.consolidationParentTransactionId);

            expect(new Set(yield* Effect.forEach(twinRefunds, refund => parentOf(refund.id)))).toEqual(
                new Set(largeCharges.map(charge => charge.id))
            );
            expect(yield* Effect.forEach([nearerRefund, constrainedRefund], refund => parentOf(refund.id))).toEqual([
                firstCharge.id,
                secondCharge.id
            ]);
        })
    );

    it.effect('moves the flexible refund off a charge a forced partial refund leaves too small for the constrained refund', () =>
        Effect.gen(function* () {
            const seed = yield* makeWindowSeed();

            const alternativeCharge = yield* seed('partial-charge-0', 0, WINDOW_CHARGE_AMOUNT, false);
            const sharedCharge = yield* seed('partial-charge-1', 10, WINDOW_CHARGE_AMOUNT, false);
            const largeCharge = yield* seed('partial-charge-2', 10, WINDOW_LARGE_CHARGE_AMOUNT, false);
            const largeRefund = yield* seed('partial-refund-0', 15, convertToMicroUnits(150), true);
            const flexibleRefund = yield* seed('partial-refund-1', 20, WINDOW_REFUND_AMOUNT, true);
            const constrainedRefund = yield* seed('partial-refund-2', 31, WINDOW_REFUND_AMOUNT, true);

            yield* runConsolidation();

            expect(
                yield* Effect.forEach([largeRefund, flexibleRefund, constrainedRefund], refund =>
                    Effect.map(
                        testQueryService.fetchTransactionById(refund.id),
                        transaction => transaction.consolidationParentTransactionId
                    )
                )
            ).toEqual([largeCharge.id, alternativeCharge.id, sharedCharge.id]);
        })
    );

    it.effect('moves a refund forced onto the closer charge when a later refund can only take that charge', () =>
        Effect.gen(function* () {
            const seed = yield* makeWindowSeed();
            const title = 'Bolt';

            const alternativeCharge = yield* seed('forced-charge-0', 0, convertToMicroUnits(120), false, title);
            const sharedCharge = yield* seed('forced-charge-1', 10, WINDOW_CHARGE_AMOUNT, false, title);
            const earlyRefund = yield* seed('forced-refund-0', 20, WINDOW_REFUND_AMOUNT, true, title);
            const constrainedRefund = yield* seed('forced-refund-1', 31, WINDOW_REFUND_AMOUNT, true, title);

            yield* runConsolidation();

            expect(
                yield* Effect.forEach([earlyRefund, constrainedRefund], refund =>
                    Effect.map(
                        testQueryService.fetchTransactionById(refund.id),
                        transaction => transaction.consolidationParentTransactionId
                    )
                )
            ).toEqual([alternativeCharge.id, sharedCharge.id]);
        })
    );

    it.effect.each([
        {
            name: 'a chain of refunds each moving one charge back',
            title: 'Uber',
            charges: [{ day: 0 }, { day: 20 }, { day: 40 }],
            refunds: [
                { day: 25, amount: 60, chargeIndex: 0 },
                { day: 45, amount: 60, chargeIndex: 1 },
                { day: 55, amount: 60, chargeIndex: 2 }
            ]
        },
        {
            name: 'several refunds moving off the only charge a later refund can take',
            title: 'Bolt',
            charges: [{ day: 0 }, { day: 10 }],
            refunds: [
                { day: 15, amount: 40, chargeIndex: 0 },
                { day: 16, amount: 40, chargeIndex: 0 },
                { day: 35, amount: 80, chargeIndex: 1 }
            ]
        },
        {
            name: 'the larger refund moving instead of a smaller one that would use the room it needs',
            title: 'Lyft',
            charges: [{ day: 0 }, { day: 10 }],
            refunds: [
                { day: 5, amount: 35, chargeIndex: 0 },
                { day: 15, amount: 30, chargeIndex: 1 },
                { day: 16, amount: 60, chargeIndex: 0 },
                { day: 35, amount: 70, chargeIndex: 1 }
            ]
        },
        {
            name: 'an exact-title refund moving off the only charge a localized refund of the same merchant can take',
            title: 'Uber',
            charges: [{ day: 0 }, { day: 10 }],
            refunds: [
                { day: 20, amount: 60, chargeIndex: 0 },
                { day: 31, amount: 60, chargeIndex: 1, title: 'Скасування. Uber' }
            ]
        }
    ])('pairs every refund when $name makes room for a stranded refund', ({ title, charges, refunds }) =>
        Effect.gen(function* () {
            const seed = yield* makeWindowSeed();
            const seededCharges = yield* Effect.forEach(charges, (charge, index) =>
                seed(`relocate-charge-${index}`, charge.day, WINDOW_CHARGE_AMOUNT, false, title)
            );
            const seededRefunds = yield* Effect.forEach(refunds, (refund, index) =>
                seed(`relocate-refund-${index}`, refund.day, convertToMicroUnits(refund.amount), true, refund.title ?? title)
            );

            yield* runConsolidation();

            expect(
                yield* Effect.forEach(seededRefunds, refund =>
                    Effect.map(
                        testQueryService.fetchTransactionById(refund.id),
                        transaction => transaction.consolidationParentTransactionId
                    )
                )
            ).toEqual(refunds.map(({ chargeIndex }) => seededCharges[chargeIndex].id));
        })
    );
});
