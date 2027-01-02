import { vi } from 'bun:test';

import {
    CategorySourceEnum,
    ExpenseTransactionCreateInputSchema,
    ExternalSourceEnum,
    TransactionEntryTypeEnum,
    TransactionTypeEnum,
    TransactionUpdatedByEnum,
    TransferTransactionCreateInputSchema
} from '@budgie/contracts';
import { buildTransferEntries } from '@budgie/ledger';
import { beforeEach, describe, expect, it } from '@effect/vitest';
import { standardSchemaResolver } from '@hookform/resolvers/standard-schema';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Schema from 'effect/Schema';
import { createFormControl } from 'react-hook-form';

import { useUpdateTransactionForm } from '../src/transaction/hook/use-update-transaction-form.hook';

import type { TransactionCreateInputInterface } from '@budgie/contracts';

const save = vi.hoisted(() => vi.fn<(effect: Effect.Effect<void>) => void>());
const formRef = vi.hoisted<{ current: unknown }>(() => ({ current: null }));

vi.mock('react', async importOriginal => ({
    ...(await importOriginal<typeof import('react')>()),
    useLayoutEffect: (commit: () => void) => void commit(),
    useRef: (initial: unknown) => {
        formRef.current ??= initial;

        return formRef;
    }
}));

vi.mock('expo-haptics', () => ({ NotificationFeedbackType: { Success: 'success' } }));
vi.mock('../src/@generic/hook/use-vibration.hook', () => ({ useVibration: () => [vi.fn(), vi.fn(), vi.fn()] }));

vi.mock('@lingui/core/macro', () => ({ msg: (message: unknown) => message, t: (parts: TemplateStringsArray) => parts.join('') }));
vi.mock('@lingui/react/macro', () => ({ useLingui: () => ({ t: (parts: TemplateStringsArray) => parts.join('') }) }));
vi.mock('../src/@generic/hook/use-screen-flight.hook', () => ({ useScreenFlight: () => ({ finishWhenFocused: vi.fn(), run: save }) }));
vi.mock('../src/transaction/hook/use-delete-transaction.hook', () => ({ useDeleteTransaction: vi.fn() }));
vi.mock('../src/@generic/utils/go-back-or-replace.util', () => ({ goBackOrReplace: vi.fn() }));
vi.mock('../src/recurring/utils/schedule-recurring-refresh.util', () => ({ scheduleRecurringRefresh: () => Effect.void }));
vi.mock('../src/@generic/utils/toast-on-failure.util', () => ({ toastOnFailure: () => (effect: unknown) => effect }));
vi.mock('react-hook-form', async importOriginal => {
    const original = await importOriginal<typeof import('react-hook-form')>();

    return { ...original, useForm: original.createFormControl };
});

const transaction: TransactionCreateInputInterface = {
    type: TransactionTypeEnum.EXPENSE,
    title: 'Fixture bank merchant and payment reference '.repeat(4),
    comment: '',
    operatedAt: new Date('2026-09-29T12:00:00Z'),
    externalId: 'fixture-bank-payment',
    externalSource: ExternalSourceEnum.ENABLE_BANKING,
    updatedBy: TransactionUpdatedByEnum.RULE,
    toAccountId: null,
    fromAccountId: 1,
    exchangeRate: 1,
    amount: 10,
    tagIds: [1],
    entries: [
        {
            accountId: 1,
            categoryId: 1,
            categorySource: CategorySourceEnum.RULE,
            mccCategoryId: null,
            type: TransactionEntryTypeEnum.CREDIT,
            amount: 10
        }
    ]
};

describe('update transaction form', () => {
    beforeEach(() => {
        formRef.current = null;
        save.mockClear();
    });

    it.effect.each([
        { openedComplete: false, queueWhilePartial: true, feeOnly: false },
        { openedComplete: true, queueWhilePartial: true, feeOnly: false },
        { openedComplete: true, queueWhilePartial: false, feeOnly: false },
        { openedComplete: true, queueWhilePartial: false, feeOnly: true },
        { openedComplete: false, queueWhilePartial: true, feeOnly: true }
    ])('rejects stale keypad saves after a transfer account returns: %o', ({ openedComplete, queueWhilePartial, feeOnly }) =>
        Effect.gen(function* () {
            const transfer = { fromAccountId: 1, toAccountId: 2, amount: 100 };
            const [credit, debit] = buildTransferEntries(transfer);
            const principals = [credit, { ...debit, amount: 110 }];
            const fees = feeOnly ? [{ ...credit, accountId: 3, type: TransactionEntryTypeEnum.FEE, amount: 2 }] : [];
            const restored = {
                ...transaction,
                ...transfer,
                type: TransactionTypeEnum.TRANSFER,
                exchangeRate: 100 / 110,
                entries: [...principals, ...fees]
            };
            const config = { id: 1, schema: TransferTransactionCreateInputSchema, persistedTitle: restored.title };
            const partial = feeOnly ? { ...restored, entries: principals } : { ...restored, amount: 0, entries: [principals[1]] };
            const stale = {
                ...restored,
                operatedAt: new Date('2026-09-30T12:00:00Z'),
                amount: feeOnly ? 100 : 110,
                exchangeRate: feeOnly ? 100 / 121 : 1,
                entries: feeOnly ? [credit, { ...debit, amount: 121 }, ...fees] : buildTransferEntries({ ...transfer, amount: 110 })
            };

            if (openedComplete) {
                useUpdateTransactionForm({ ...config, transaction: restored });
            }

            for (const values of [partial, restored]) {
                const { form, handleSubmit } = useUpdateTransactionForm({ ...config, transaction: values });
                if (values === restored || queueWhilePartial) {
                    form.reset(stale);
                    yield* Effect.promise(() => handleSubmit());
                }
            }

            expect(save).toHaveBeenCalledTimes(queueWhilePartial ? 2 : 1);
            for (const [queued] of save.mock.calls) {
                const exit = yield* Effect.exit(queued);
                expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toEqual(new Error('Wrong or missing account'));
            }
        })
    );

    it.effect('submits an unchanged imported title after a rule has categorized the transaction', () =>
        Effect.gen(function* () {
            const originalSave = vi.fn();
            const originalForm = createFormControl({
                defaultValues: transaction,
                resolver: standardSchemaResolver(Schema.toStandardSchemaV1(ExpenseTransactionCreateInputSchema))
            });

            yield* Effect.promise(() => originalForm.handleSubmit(originalSave)());
            expect(Object.keys(originalForm.control._formState.errors)).toEqual(['title']);
            expect(originalSave).not.toHaveBeenCalled();

            const { form, handleSubmit } = useUpdateTransactionForm({
                id: 1,
                schema: ExpenseTransactionCreateInputSchema,
                transaction,
                persistedTitle: transaction.title
            });

            yield* Effect.promise(() => handleSubmit());

            expect(form.control._formState.errors).toEqual({});
            expect(save).toHaveBeenCalledOnce();
        })
    );

    it.effect('rejects an overlong receipt-prefilled title that differs from the persisted one', () =>
        Effect.gen(function* () {
            const { handleSubmit } = useUpdateTransactionForm({
                id: 1,
                schema: ExpenseTransactionCreateInputSchema,
                transaction,
                persistedTitle: 'Fixture bank merchant'
            });

            yield* Effect.promise(() => handleSubmit());

            expect(save).not.toHaveBeenCalled();
        })
    );

    it.effect.each([
        { title: 'A different overlong title '.repeat(6) },
        { comment: 'A'.repeat(256) },
        { type: TransactionTypeEnum.INCOME },
        { exchangeRate: 0 },
        { entries: [{ ...transaction.entries[0], amount: 0 }] }
    ])('still rejects invalid edits: %s', changes =>
        Effect.gen(function* () {
            const { form, handleSubmit } = useUpdateTransactionForm({
                id: 1,
                schema: ExpenseTransactionCreateInputSchema,
                transaction,
                persistedTitle: transaction.title
            });

            form.reset({ ...transaction, ...changes });
            yield* Effect.promise(() => handleSubmit());

            expect(save).not.toHaveBeenCalled();
            expect(Object.keys(form.control._formState.errors)).not.toHaveLength(0);
        })
    );
});
