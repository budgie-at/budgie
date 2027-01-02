import { describe, expect, it, vi } from 'bun:test';

import {
    CategorySourceEnum,
    CurrencyEnum,
    InstrumentTypeEnum,
    PERSONAL_SYNC_ZONE,
    TransactionEntryTypeEnum,
    TransactionTypeEnum
} from '@budgie/contracts';

import { useTransferFees } from '../src/transaction/hook/use-transfer-fees.hook';
import { applyTransferDestinationAmount } from '../src/transaction/utils/apply-transfer-destination-amount.util';
import { buildTransferFeeEntries } from '../src/transaction/utils/build-transfer-fee-entries.util';
import { buildTransferFormEntries } from '../src/transaction/utils/build-transfer-form-entries.util';
import { convertTransactionToInput } from '../src/transaction/utils/convert-transaction-to-input.util';
import { formatTransactionInfoAmount } from '../src/transaction/utils/format-transaction-info-amount.util';
import { getTransferFeeBaseAmount } from '../src/transaction/utils/get-transfer-fee-base-amount.util';
import { getTransferFeeFields } from '../src/transaction/utils/get-transfer-fee-fields.util';
import { replaceTransferFee } from '../src/transaction/utils/replace-transfer-fee.util';
import { resolveTransactionAmountEntries } from '../src/transaction/utils/resolve-transaction-amount-entries.util';
import { selectStatisticsAmountTransaction } from '../src/transaction/utils/select-statistics-amount-transaction.util';

import { buildAccount } from './fixture/build-account';
import { buildIncomingTransaction } from './fixture/build-incoming-transaction';

import type { ModalParams } from '../src/@generic/type/modal-params.type';
import type { ModalResult } from '../src/@generic/type/modal-result.type';
import type { TransactionCreateInputInterface, TransactionWithRelationsEntityInterface } from '@budgie/contracts';
import type { SetValueConfig } from 'react-hook-form';

const { watchEntries, openFee, getValues, setValue } = vi.hoisted(() => ({
    watchEntries: vi.fn<() => TransactionCreateInputInterface['entries']>(),
    openFee: vi.fn<(params: ModalParams<'/transaction-fee'>, onResult: (result: ModalResult<'/transaction-fee'>) => void) => void>(),
    getValues: vi.fn<(name: 'entries') => TransactionCreateInputInterface['entries']>(),
    setValue: vi.fn<(name: 'entries', entries: TransactionCreateInputInterface['entries'], options: SetValueConfig) => void>()
}));

vi.mock('@lingui/core/macro', () => ({ msg: (message: unknown) => message, t: (parts: TemplateStringsArray) => parts.join('') }));
vi.mock('@lingui/react/macro', () => ({ useLingui: () => ({ t: (parts: TemplateStringsArray) => parts.join('') }) }));
vi.mock('react-hook-form', () => ({ useFormContext: () => ({ getValues, setValue }), useWatch: watchEntries }));
vi.mock('../src/@generic/hook/use-open-modal/use-open-modal.hook', () => ({ useOpenModal: () => openFee }));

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
});

describe('fees on transfer accounts', () => {
    const swapped = { fromAccountId: 2, toAccountId: 1, amount: 25 };
    const principal = buildTransferFormEntries([], { fromAccountId: 1, toAccountId: 2, amount: 25 }, 30);
    const sending = { ...principal[0], type: TransactionEntryTypeEnum.FEE, amount: 2, categoryId: 7 };
    const receiving = { ...principal[1], type: TransactionEntryTypeEnum.FEE, amount: 1, categoryId: 8 };
    const second = { ...sending, amount: 1 };

    it.each([
        { name: 'both sides', fees: [sending, receiving], saved: [3, 4] },
        { name: 'the receiving side', fees: [receiving], saved: [4] },
        { name: 'the sending side', fees: [sending], saved: [3] },
        { name: 'a third account', fees: [{ ...sending, accountId: 5 }], saved: [5] }
    ])('keeps a fee on $name there and values it again', ({ fees, saved }) => {
        const entries = [...principal, ...fees.map(fee => ({ ...fee, baseInstrumentId: 3, baseExchangeRate: 1, baseAmount: 9 }))];
        const built = buildTransferFeeEntries(entries, { fromAccountId: 3, toAccountId: 4 });

        expect(built.map(({ accountId, baseAmount }) => [accountId, baseAmount])).toEqual(saved.map(accountId => [accountId, null]));
    });

    it('keeps the fee of a new transfer on the sender', () => {
        expect(buildTransferFeeEntries([sending], swapped)).toMatchObject([{ accountId: 2, amount: 2 }]);
    });

    it.each([
        { half: 'outgoing', transaction: outgoing, sides: { fromAccountId: 3, toAccountId: 0 } },
        { half: 'incoming', transaction: incoming, sides: { fromAccountId: 0, toAccountId: 4 } }
    ])('edits a third-account fee in its own currency on the $half half', ({ transaction, sides }) => {
        const wallet = buildAccount({
            id: 5,
            syncZone: PERSONAL_SYNC_ZONE,
            instrumentId: 5,
            instrument: { ...account.instrument, id: 5, type: InstrumentTypeEnum.CRYPTO, code: 'USDT', symbol: 'USDT' }
        });
        const fee = { ...sending, accountId: wallet.id };
        const entries = [...convertTransactionToInput(transaction).entries, fee];

        watchEntries.mockReturnValueOnce(entries);
        openFee.mockClear();
        getValues.mockReset().mockReturnValueOnce(entries);
        setValue.mockClear();

        const [field] = useTransferFees({
            accounts: transaction,
            isIncoming: transaction === incoming,
            storedEntries: [...transaction.entries, { account: wallet }],
            defaultInstrument: account.instrument,
            variant: 'default'
        });

        expect(field).toMatchObject({ amount: 2, currencySymbol: 'USDT', instrumentType: InstrumentTypeEnum.CRYPTO });
        field.onPress();
        expect(openFee).toHaveBeenCalledWith(
            expect.objectContaining({ accountId: wallet.id, currencySymbol: 'USDT', entry: fee }),
            expect.anything()
        );

        const [[, onResult]] = openFee.mock.calls;

        onResult([{ ...sending, amount: 3 }]);
        expect(getValues).toHaveBeenCalledWith('entries');
        expect(setValue).toHaveBeenCalledWith('entries', entries.with(field.index, { ...fee, amount: 3 }), {
            shouldDirty: true,
            shouldValidate: false
        });

        const [[, edited]] = setValue.mock.calls;

        expect(buildTransferFeeEntries(edited, sides)).toMatchObject([{ accountId: wallet.id, amount: 3 }]);
        expect(buildTransferFeeEntries(edited, swapped)).toMatchObject([{ accountId: wallet.id, amount: 3 }]);

        getValues.mockReturnValueOnce(edited);
        onResult([{ ...sending, amount: 4 }]);
        expect(setValue).toHaveBeenCalledTimes(1);
    });

    it.each([
        { name: 'the sending fee next to a receiving one', fees: [receiving, sending], selected: 1 },
        { name: 'the receiving fee next to a sending one', fees: [receiving, sending], selected: 0 },
        { name: 'the first of two fees on one account', fees: [sending, second], selected: 0 },
        { name: 'the second of two fees on one account', fees: [sending, second], selected: 1 }
    ])('adds, edits or removes only $name', ({ fees, selected }) => {
        const entries = [...principal, ...fees];
        const fee = fees[selected];
        const other = fees[1 - selected];
        const field = getTransferFeeFields(entries)[selected];
        const edited = replaceTransferFee(entries, field.index, fee.accountId, [{ ...fee, amount: 5 }]);

        expect(field.entry).toBe(fee);
        expect(edited).toEqual([...principal, ...fees.with(selected, { ...fee, amount: 5 })]);
        expect(replaceTransferFee(edited, field.index, fee.accountId, [])).toEqual([...principal, other]);
        expect(replaceTransferFee([...principal, other], 3, fee.accountId, [fee])).toEqual([...principal, other, fee]);
    });

    it('keeps both sides when retrying a failed save after swapping accounts', () => {
        const fees = buildTransferFeeEntries([...principal, receiving, sending], swapped);
        const retry = [...buildTransferFormEntries(principal, swapped, 30), ...fees];

        expect(fees).toMatchObject([
            { accountId: 1, amount: 1 },
            { accountId: 2, amount: 2 }
        ]);
        expect(buildTransferFeeEntries(retry, swapped)).toEqual(fees);
    });
});

describe('transfer fees in a category', () => {
    const euro = buildAccount({
        id: 2,
        instrumentId: 2,
        instrument: { ...account.instrument, id: 2, code: CurrencyEnum.EUR, symbol: '€' }
    });
    const fee = { ...incoming.entries[0], type: TransactionEntryTypeEnum.FEE, categoryId: 7, amount: 2_005_000 };
    const foreign = { ...fee, account: euro, accountId: euro.id, amount: 1_000_000, baseInstrumentId: 1, baseAmount: 1_115_000 };
    const transfer = { ...incoming, fromAccountId: euro.id, fromAccount: euro, entries: [...incoming.entries, fee, foreign] };

    it('shows both matching fees in base currency, rounding each before adding', () => {
        const selected = selectStatisticsAmountTransaction(transfer, [7]);
        const { fees, fromEntry, toEntry } = resolveTransactionAmountEntries(selected, null);

        expect(fromEntry).toBeNull();
        expect(toEntry).toBeNull();
        expect(fees?.map(entry => getTransferFeeBaseAmount(entry, 1, null))).toEqual([2_010_000, 1_120_000]);
        expect(getTransferFeeBaseAmount(foreign, 3, { amount: 1_250_000, exchangeRate: 1.25 })).toBe(1_250_000);
    });

    it('keeps a single matching fee in its own currency', () => {
        const selected = selectStatisticsAmountTransaction({ ...transfer, entries: [foreign, { ...fee, categoryId: 8 }] }, [7]);

        expect(resolveTransactionAmountEntries(selected, null).fromEntry?.amount).toBe(foreign.amount);
    });
});
