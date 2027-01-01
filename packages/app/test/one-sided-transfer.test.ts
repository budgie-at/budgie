import { describe, expect, it, vi } from 'bun:test';

import { CategorySourceEnum, TransactionEntryTypeEnum, TransactionTypeEnum } from '@budgie/contracts';

import { applyTransferDestinationAmount } from '../src/transaction/utils/apply-transfer-destination-amount.util';
import { buildTransferFeeEntries } from '../src/transaction/utils/build-transfer-fee-entries.util';
import { buildTransferFormEntries } from '../src/transaction/utils/build-transfer-form-entries.util';
import { convertTransactionToInput } from '../src/transaction/utils/convert-transaction-to-input.util';
import { formatTransactionInfoAmount } from '../src/transaction/utils/format-transaction-info-amount.util';
import { resolveTransactionAmountEntries } from '../src/transaction/utils/resolve-transaction-amount-entries.util';

import { buildAccount } from './fixture/build-account';
import { buildIncomingTransaction } from './fixture/build-incoming-transaction';

import type { TransactionWithRelationsEntityInterface } from '@budgie/contracts';

vi.mock('@lingui/core/macro', () => ({ msg: (message: unknown) => message, t: (parts: TemplateStringsArray) => parts.join('') }));

const account = buildAccount();
const incoming = buildIncomingTransaction(account, { type: TransactionTypeEnum.TRANSFER });
const outgoing: TransactionWithRelationsEntityInterface = {
    ...incoming,
    fromAccountId: account.id,
    fromAccount: account,
    toAccountId: null,
    toAccount: null,
    entries: incoming.entries.map(entry => ({ ...entry, type: TransactionEntryTypeEnum.CREDIT }))
};

describe('one-sided transfer', () => {
    it.each([
        { half: 'incoming', transaction: incoming, shown: '+25' },
        { half: 'outgoing', transaction: outgoing, shown: '25' }
    ])('opens and shows the $half half with its amount and direction', ({ transaction, shown }) => {
        expect(convertTransactionToInput(transaction).amount).toBe(25);
        expect(formatTransactionInfoAmount(transaction, String)).toBe(shown);
    });

    it('shows the received amount of the incoming half without its fee', () => {
        const [entry] = incoming.entries;
        const withFee = { ...incoming, entries: [entry, { ...entry, type: TransactionEntryTypeEnum.FEE, amount: 2_000_000 }] };

        expect(resolveTransactionAmountEntries(withFee, null).toEntry?.amount).toBe(entry.amount);
        expect(resolveTransactionAmountEntries({ ...withFee, entries: [withFee.entries[1]] }, null).toEntry?.amount).toBe(2_000_000);
    });

    it('drops the original currency of a received amount that changed', () => {
        const entries = [{ ...incoming.entries[0], amount: 10, quotedAmount: 9, quotedInstrumentId: 3, quotedUnitPrice: 1 }];

        expect(applyTransferDestinationAmount(entries, 12)).toMatchObject([{ amount: 12, quotedAmount: null, quotedUnitPrice: null }]);
    });

    it('builds valid entries for a new transfer', () => {
        const entries = buildTransferFormEntries([], { fromAccountId: 1, toAccountId: 2, amount: 30 }, 40);

        expect(entries.map(({ accountId, amount, categoryId }) => [accountId, amount, categoryId])).toEqual([
            [1, 30, null],
            [2, 40, null]
        ]);
    });

    it.each([
        { half: 'incoming', transaction: incoming, completed: { fromAccountId: 2, toAccountId: 1 } },
        { half: 'outgoing', transaction: outgoing, completed: { fromAccountId: 1, toAccountId: 2 } }
    ])('keeps the category and bank details of the $half half with and without the missing account', ({ transaction, completed }) => {
        const category = {
            categoryId: 7,
            categorySource: CategorySourceEnum.USER,
            externalId: 'bank-entry',
            toIban: 'AT00',
            providerBalance: 9
        };
        const input = convertTransactionToInput(transaction);
        const entries = input.entries.map(entry => ({
            ...entry,
            ...category,
            baseInstrumentId: 3,
            baseExchangeRate: 1,
            baseAmount: 25_000_000
        }));
        const sides = { fromAccountId: input.fromAccountId ?? 0, toAccountId: input.toAccountId ?? 0 };
        const kept = { accountId: 1, type: entries[0].type, amount: 30, ...category, baseAmount: null };

        expect(buildTransferFormEntries(entries, { ...sides, amount: 30 }, 30)).toMatchObject([kept]);

        const both = buildTransferFormEntries(entries, { ...completed, amount: 30 }, 30);

        expect(both).toHaveLength(2);
        expect(both.filter(entry => entry.accountId === 1)).toMatchObject([kept]);
        expect(both.find(entry => entry.accountId === 2)?.categoryId).toBeNull();
    });

    it.each([
        { name: 'a fee on both sides', isFeeOnDestination: true, storedFromAccountId: 1, accountIds: [1, 2], saved: [3, 4] },
        { name: 'a fee on the receiving side', isFeeOnDestination: true, storedFromAccountId: null, accountIds: [2], saved: [4] },
        { name: 'a receiving fee edited after a swap', isFeeOnDestination: true, storedFromAccountId: 1, accountIds: [1], saved: [4] },
        { name: 'a receiving fee left alone after a swap', isFeeOnDestination: true, storedFromAccountId: 1, accountIds: [2], saved: [4] },
        { name: 'a fee on the sending side', isFeeOnDestination: false, storedFromAccountId: 1, accountIds: [1], saved: [3] }
    ])('keeps $name on its side and values it again', ({ accountIds, isFeeOnDestination, saved, storedFromAccountId }) => {
        const entries = accountIds.map(accountId => ({
            ...incoming.entries[0],
            accountId,
            type: TransactionEntryTypeEnum.FEE,
            baseInstrumentId: 3,
            baseExchangeRate: 1,
            baseAmount: 9
        }));
        const fees = buildTransferFeeEntries(entries, { fromAccountId: 3, toAccountId: 4 }, { isFeeOnDestination, storedFromAccountId });

        expect(fees.map(({ accountId, baseAmount }) => [accountId, baseAmount])).toEqual(saved.map(accountId => [accountId, null]));
    });
});
