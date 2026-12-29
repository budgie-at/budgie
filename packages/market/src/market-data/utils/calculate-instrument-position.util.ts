import { TransactionEntryTypeEnum, convertFromMicroUnits } from '@budgie/contracts';

import { isDefined, isNotEmptyArray, isPositiveNumber } from '@rnw-community/shared';

import type { InstrumentPositionLotInterface } from '../interface/instrument-position-lot.interface';
import type { InstrumentPositionInterface } from '../interface/instrument-position.interface';
import type { InstrumentPositionEntryRowInterface } from '@budgie/contracts';

class InstrumentPositionLotQueue {
    private head = 0;
    private lots: InstrumentPositionLotInterface[];

    constructor(lots: InstrumentPositionLotInterface[] = []) {
        this.lots = lots;
    }

    open(): readonly InstrumentPositionLotInterface[] {
        return this.head === 0 ? this.lots : this.lots.slice(this.head);
    }

    add(lot: InstrumentPositionLotInterface): void {
        if (isPositiveNumber(lot.amount)) {
            this.lots.push(lot);
        }
    }

    consume(amount: number): InstrumentPositionLotInterface[] {
        const consumed: InstrumentPositionLotInterface[] = [];
        let remainingAmount = amount;
        while (isPositiveNumber(remainingAmount) && this.head < this.lots.length) {
            const lot = this.lots[this.head];
            const consumedAmount = Math.min(lot.amount, remainingAmount);
            const consumedCost = isDefined(lot.baseAmount) ? (lot.baseAmount * consumedAmount) / lot.amount : null;
            consumed.push({ amount: consumedAmount, baseAmount: consumedCost, order: lot.order });
            if (lot.amount > consumedAmount) {
                this.lots[this.head] = {
                    ...lot,
                    amount: lot.amount - consumedAmount,
                    baseAmount: isDefined(lot.baseAmount) ? lot.baseAmount - (consumedCost ?? 0) : null
                };
            } else {
                this.head += 1;
            }
            remainingAmount -= consumedAmount;
        }
        if (this.head * 2 >= this.lots.length) {
            this.lots = this.lots.slice(this.head);
            this.head = 0;
        }

        return consumed;
    }
}

export const calculateInstrumentPosition = (
    entries: readonly InstrumentPositionEntryRowInterface[],
    accountIds?: readonly number[]
): InstrumentPositionInterface => {
    const inactiveAccountIds = new Set(entries.filter(entry => entry.isActive === false).map(entry => entry.accountId ?? 0));
    const isReported = (accountId: number) => (isDefined(accountIds) ? accountIds.includes(accountId) : !inactiveAccountIds.has(accountId));
    const accountLots = new Map<number, InstrumentPositionLotQueue>();
    let realizedProfitLossMicro = 0;
    for (const [order, entry] of entries.entries()) {
        const accountId = entry.accountId ?? 0;
        const queue = accountLots.get(accountId) ?? new InstrumentPositionLotQueue();
        if (isDefined(entry.transferAccountId)) {
            if (entry.type === TransactionEntryTypeEnum.CREDIT) {
                const consumed = queue.consume(entry.amount);
                accountLots.set(accountId, queue);
                const destinationLots = accountLots.get(entry.transferAccountId)?.open() ?? [];
                accountLots.set(
                    entry.transferAccountId,
                    new InstrumentPositionLotQueue(destinationLots.concat(consumed).sort((left, right) => left.order - right.order))
                );
            }
        } else if (entry.isAdjustment === true && isDefined(entry.baseAmount)) {
            const lots = queue.open();
            const quantity = lots.reduce((total, lot) => total + lot.amount, 0);
            const nextQuantity = quantity + (entry.type === TransactionEntryTypeEnum.DEBIT ? entry.amount : -entry.amount);
            const rescaledLots = isPositiveNumber(quantity)
                ? lots.map(lot => ({ ...lot, amount: (lot.amount * Math.max(0, nextQuantity)) / quantity }))
                : [{ amount: Math.max(0, nextQuantity), baseAmount: 0, order }];
            accountLots.set(accountId, new InstrumentPositionLotQueue(rescaledLots.filter(lot => isPositiveNumber(lot.amount))));
        } else if (entry.type === TransactionEntryTypeEnum.DEBIT) {
            queue.add({
                amount: entry.amount,
                baseAmount: isDefined(entry.baseAmount) ? entry.baseAmount + (entry.feeBaseAmount ?? 0) : null,
                order
            });
            accountLots.set(accountId, queue);
        } else {
            const consumed = queue.consume(entry.amount);
            if (
                entry.type === TransactionEntryTypeEnum.CREDIT &&
                entry.isAdjustment !== true &&
                isDefined(entry.baseAmount) &&
                consumed.every(lot => isDefined(lot.baseAmount)) &&
                isReported(accountId)
            ) {
                realizedProfitLossMicro +=
                    entry.baseAmount - (entry.feeBaseAmount ?? 0) - consumed.reduce((total, lot) => total + (lot.baseAmount ?? 0), 0);
            }
            accountLots.set(accountId, queue);
        }
    }
    const lots = [...accountLots]
        .flatMap(([accountId, queue]) => (isReported(accountId) ? queue.open() : []))
        .filter(lot => isDefined(lot.baseAmount) && isPositiveNumber(lot.amount));
    const amountMicro = lots.reduce((total, lot) => total + lot.amount, 0);
    const costBasisMicro = isNotEmptyArray(lots) ? lots.reduce((total, lot) => total + (lot.baseAmount ?? 0), 0) : null;

    return {
        amount: convertFromMicroUnits(amountMicro),
        realizedProfitLoss: convertFromMicroUnits(realizedProfitLossMicro),
        costBasis: isDefined(costBasisMicro) ? convertFromMicroUnits(costBasisMicro) : null,
        averageCost: isDefined(costBasisMicro) && isPositiveNumber(amountMicro) ? costBasisMicro / amountMicro : null
    };
};
