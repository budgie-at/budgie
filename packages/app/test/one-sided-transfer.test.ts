import { describe, expect, it, vi } from 'bun:test';

import { CategorySourceEnum, TransactionEntryTypeEnum, TransactionTypeEnum } from '@budgie/contracts';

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
        const category = { categoryId: 7, categorySource: CategorySourceEnum.USER, externalId: 'bank-entry', toIban: 'AT00', providerBalance: 9 };
        const input = convertTransactionToInput(transaction);
        const entries = input.entries.map(entry => ({ ...entry, ...category }));
        const sides = { fromAccountId: input.fromAccountId ?? 0, toAccountId: input.toAccountId ?? 0 };
        const kept = expect.objectContaining({ accountId: 1, type: entries[0].type, amount: 30, ...category });

        expect(buildTransferFormEntries(entries, { ...sides, amount: 30 }, 30)).toEqual([kept]);

        const both = buildTransferFormEntries(entries, { ...completed, amount: 30 }, 30);

        expect(both).toHaveLength(2);
        expect(both).toContainEqual(kept);
        expect(both.find(entry => entry.accountId === 2)?.categoryId).toBeNull();
    });
});
