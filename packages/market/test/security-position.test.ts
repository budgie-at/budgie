import { PRECISION, TransactionEntryTypeEnum } from '@budgie/contracts';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { calculateInstrumentPosition } from '../src/market-data/utils/calculate-instrument-position.util';

const opening = { type: TransactionEntryTypeEnum.DEBIT, amount: 2 * PRECISION, baseAmount: 100 * PRECISION };

it.effect('reports realized FIFO profit after a partial sale', () =>
    Effect.sync(() => {
        expect(
            calculateInstrumentPosition([
                opening,
                { type: TransactionEntryTypeEnum.DEBIT, amount: 2 * PRECISION, baseAmount: 200 * PRECISION },
                { type: TransactionEntryTypeEnum.CREDIT, amount: 3 * PRECISION, baseAmount: 300 * PRECISION }
            ])
        ).toMatchObject({ amount: 1, costBasis: 100, realizedProfitLoss: 100 });
    })
);

it.effect('adds purchase fees and subtracts sale fees', () =>
    Effect.sync(() => {
        expect(
            calculateInstrumentPosition([
                { type: TransactionEntryTypeEnum.DEBIT, amount: 2 * PRECISION, baseAmount: 100 * PRECISION, feeBaseAmount: 2 * PRECISION },
                { type: TransactionEntryTypeEnum.CREDIT, amount: PRECISION, baseAmount: 80 * PRECISION, feeBaseAmount: 3 * PRECISION }
            ])
        ).toMatchObject({ amount: 1, costBasis: 51, realizedProfitLoss: 26 });
    })
);

it.effect('preserves total cost after a split quantity adjustment', () =>
    Effect.sync(() => {
        expect(
            calculateInstrumentPosition([
                opening,
                { type: TransactionEntryTypeEnum.DEBIT, amount: 2 * PRECISION, baseAmount: 0, isAdjustment: true }
            ])
        ).toMatchObject({ amount: 4, costBasis: 100, averageCost: 25 });
    })
);

it.effect('preserves cost and realized return through reverse splits and quantity fixes', () =>
    Effect.sync(() => {
        expect(
            calculateInstrumentPosition([
                opening,
                { type: TransactionEntryTypeEnum.CREDIT, amount: PRECISION, baseAmount: 0, isAdjustment: true },
                { type: TransactionEntryTypeEnum.CREDIT, amount: PRECISION / 2, baseAmount: 0, isAdjustment: true },
                { type: TransactionEntryTypeEnum.CREDIT, amount: PRECISION / 4, baseAmount: 70 * PRECISION }
            ])
        ).toMatchObject({ amount: 0.25, costBasis: 50, realizedProfitLoss: 20 });
        expect(
            calculateInstrumentPosition([
                opening,
                { type: TransactionEntryTypeEnum.CREDIT, amount: 2 * PRECISION, baseAmount: 0, isAdjustment: true }
            ])
        ).toMatchObject({ amount: 0, costBasis: null, realizedProfitLoss: 0 });
    })
);

it.effect('rescales split lots before a FIFO sale', () =>
    Effect.sync(() => {
        expect(
            calculateInstrumentPosition([
                opening,
                { type: TransactionEntryTypeEnum.DEBIT, amount: 2 * PRECISION, baseAmount: 0, isAdjustment: true },
                { type: TransactionEntryTypeEnum.CREDIT, amount: 2 * PRECISION, baseAmount: 60 * PRECISION }
            ])
        ).toMatchObject({ amount: 2, costBasis: 50, realizedProfitLoss: 10 });
    })
);

it.effect('carries original FIFO cost between accounts and realizes profit in the destination scope', () =>
    Effect.sync(() => {
        const entries = [
            { ...opening, accountId: 1, amount: PRECISION },
            { accountId: 1, transferAccountId: 2, type: TransactionEntryTypeEnum.CREDIT, amount: PRECISION, baseAmount: 150 * PRECISION },
            { accountId: 2, transferAccountId: 1, type: TransactionEntryTypeEnum.DEBIT, amount: PRECISION, baseAmount: 150 * PRECISION },
            { accountId: 2, type: TransactionEntryTypeEnum.CREDIT, amount: PRECISION, baseAmount: 160 * PRECISION }
        ];
        expect(calculateInstrumentPosition(entries, [2])).toMatchObject({ amount: 0, realizedProfitLoss: 60 });
        expect(calculateInstrumentPosition(entries, [1])).toMatchObject({ amount: 0, realizedProfitLoss: 0 });
    })
);

it.effect('keeps known crypto cost when a negative adjustment consumes an unknown opening lot', () =>
    Effect.sync(() => {
        expect(
            calculateInstrumentPosition([
                { type: TransactionEntryTypeEnum.DEBIT, amount: PRECISION, baseAmount: null, isAdjustment: true },
                { type: TransactionEntryTypeEnum.DEBIT, amount: PRECISION, baseAmount: 100 * PRECISION },
                { type: TransactionEntryTypeEnum.CREDIT, amount: PRECISION / 10, baseAmount: null, isAdjustment: true }
            ])
        ).toMatchObject({ amount: 1, costBasis: 100, realizedProfitLoss: 0 });
    })
);

it.effect('rescales every FIFO lot in a reverse split without moving cost between lots', () =>
    Effect.sync(() => {
        expect(
            calculateInstrumentPosition([
                opening,
                { type: TransactionEntryTypeEnum.DEBIT, amount: 2 * PRECISION, baseAmount: 200 * PRECISION },
                { type: TransactionEntryTypeEnum.CREDIT, amount: 2 * PRECISION, baseAmount: 0, isAdjustment: true },
                { type: TransactionEntryTypeEnum.CREDIT, amount: PRECISION, baseAmount: 160 * PRECISION }
            ])
        ).toMatchObject({ amount: 1, costBasis: 200, realizedProfitLoss: 60 });
    })
);

it.effect('keeps transferred lots in original purchase order', () =>
    Effect.sync(() => {
        expect(
            calculateInstrumentPosition(
                [
                    { accountId: 1, type: TransactionEntryTypeEnum.DEBIT, amount: PRECISION, baseAmount: 100 * PRECISION },
                    { accountId: 2, type: TransactionEntryTypeEnum.DEBIT, amount: PRECISION, baseAmount: 200 * PRECISION },
                    {
                        accountId: 1,
                        transferAccountId: 2,
                        type: TransactionEntryTypeEnum.CREDIT,
                        amount: PRECISION,
                        baseAmount: 250 * PRECISION
                    },
                    {
                        accountId: 2,
                        transferAccountId: 1,
                        type: TransactionEntryTypeEnum.DEBIT,
                        amount: PRECISION,
                        baseAmount: 250 * PRECISION
                    },
                    { accountId: 2, type: TransactionEntryTypeEnum.CREDIT, amount: PRECISION, baseAmount: 300 * PRECISION }
                ],
                [2]
            )
        ).toMatchObject({ amount: 1, costBasis: 200, realizedProfitLoss: 200 });
    })
);

it.effect('leaves inactive accounts out of an unscoped position', () =>
    Effect.sync(() => {
        expect(
            calculateInstrumentPosition([
                { accountId: 1, isActive: true, type: TransactionEntryTypeEnum.DEBIT, amount: PRECISION, baseAmount: 100 * PRECISION },
                { accountId: 2, isActive: false, type: TransactionEntryTypeEnum.DEBIT, amount: PRECISION, baseAmount: 50 * PRECISION }
            ])
        ).toMatchObject({ amount: 1, costBasis: 100 });
    })
);

it.effect('keeps FIFO order for split lots moved by a same-account transfer', () =>
    Effect.sync(() => {
        expect(
            calculateInstrumentPosition([
                { accountId: 1, type: TransactionEntryTypeEnum.DEBIT, amount: PRECISION, baseAmount: 100 * PRECISION },
                { accountId: 1, type: TransactionEntryTypeEnum.DEBIT, amount: PRECISION, baseAmount: 200 * PRECISION },
                { accountId: 1, transferAccountId: 1, type: TransactionEntryTypeEnum.CREDIT, amount: 1.5 * PRECISION, baseAmount: 0 },
                { accountId: 1, type: TransactionEntryTypeEnum.CREDIT, amount: PRECISION, baseAmount: 150 * PRECISION }
            ])
        ).toMatchObject({ amount: 1, costBasis: 200, realizedProfitLoss: 50 });
    })
);

it.effect('sells the oldest open lots through a long interleaved history without carrying state between calls', () =>
    Effect.sync(() => {
        const entries = Object.freeze(
            Array.from({ length: 100 }, (_, index) => [
                { type: TransactionEntryTypeEnum.DEBIT, amount: PRECISION, baseAmount: (index + 1) * PRECISION },
                ...(index >= 40 ? [{ type: TransactionEntryTypeEnum.CREDIT, amount: PRECISION, baseAmount: 100 * PRECISION }] : []),
                ...(index === 60 ? [{ type: TransactionEntryTypeEnum.DEBIT, amount: 0, baseAmount: PRECISION }] : [])
            ]).flat()
        );
        const expected = { amount: 40, costBasis: 3220, realizedProfitLoss: 4170 };

        expect(calculateInstrumentPosition(entries)).toMatchObject(expected);
        expect(calculateInstrumentPosition(entries)).toMatchObject(expected);
    })
);

it.effect('sells the earlier moved part of a split purchase first, to the last float digit', () =>
    Effect.sync(() => {
        const move = { accountId: 1, transferAccountId: 2, type: TransactionEntryTypeEnum.CREDIT, amount: PRECISION, baseAmount: 0 };
        expect(
            calculateInstrumentPosition(
                [
                    { accountId: 1, type: TransactionEntryTypeEnum.DEBIT, amount: 3 * PRECISION, baseAmount: 100 * PRECISION },
                    move,
                    move,
                    { accountId: 2, type: TransactionEntryTypeEnum.CREDIT, amount: PRECISION, baseAmount: 100 * PRECISION }
                ],
                [2]
            )
        ).toStrictEqual({
            amount: 1,
            realizedProfitLoss: 66.66666666666667,
            costBasis: 33.333333333333336,
            averageCost: 33.333333333333336
        });
    })
);
