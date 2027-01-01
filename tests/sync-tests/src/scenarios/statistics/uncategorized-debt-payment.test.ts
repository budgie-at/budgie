import { TransactionCategorizeInboxRepository } from '@budgie/categorization';
import {
    AccountDebtTypeEnum,
    AccountTypeEnum,
    DEFAULT_TRANSACTION_FILTER,
    DebtEventDirectionEnum,
    DebtEventEntityTable,
    DebtEventSourceEnum,
    ExternalSourceEnum,
    LanguageEnum,
    PRECISION,
    StatisticsRepository,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionEntryTypeEnum,
    TransactionTypeEnum,
    TransactionViewRepository
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { TestLayer, seed } from '../../harness';
import { insertOne } from '../../harness/db/insert-one';

const OPERATED_AT = new Date('2026-01-10T12:00:00Z');

const seedCashExpense = Effect.fnUntraced(function* (accountId: number, title: string, debtType: AccountDebtTypeEnum | null) {
    const transaction = yield* insertOne(TransactionEntityTable, {
        type: TransactionTypeEnum.EXPENSE,
        title,
        operatedAt: OPERATED_AT,
        comment: '',
        fromAccountId: accountId,
        toAccountId: null,
        exchangeRate: 1,
        externalId: null,
        externalSource: ExternalSourceEnum.CSV,
        updatedBy: null
    });

    yield* insertOne(TransactionEntryEntityTable, {
        transactionId: transaction.id,
        accountId,
        type: TransactionEntryTypeEnum.CREDIT,
        amount: PRECISION,
        categoryId: null,
        mccCategoryId: null,
        externalId: null,
        exchangeRate: 1,
        baseInstrumentId: 1,
        baseExchangeRate: 1,
        baseAmount: PRECISION,
        toIban: null,
        originalTransactionId: null
    });

    if (isDefined(debtType)) {
        const debtAccount = yield* seed.account({ title: `${title} debt`, type: AccountTypeEnum.DEBT, debtType });

        yield* insertOne(DebtEventEntityTable, {
            debtAccountId: debtAccount.id,
            transactionId: transaction.id,
            direction: DebtEventDirectionEnum.CLOSE,
            source: DebtEventSourceEnum.MANUAL,
            amount: PRECISION,
            operatedAt: OPERATED_AT
        });
    }
});

describe('uncategorized payments linked to a debt', () => {
    it.effect('counts what the inbox offers: instalment parts, but no borrowed or lent repayments', () =>
        Effect.gen(function* () {
            const cash = yield* seed.account({ title: 'Cash', externalId: 'debt-counter-cash' });
            yield* seedCashExpense(cash.id, 'Plain', null);
            yield* seedCashExpense(cash.id, 'Instalment', AccountDebtTypeEnum.INSTALLMENT);
            yield* seedCashExpense(cash.id, 'Lent', AccountDebtTypeEnum.LENT);
            const transactionViewRepository = yield* TransactionViewRepository;
            const transactionCategorizeInboxRepository = yield* TransactionCategorizeInboxRepository;
            const statisticsRepository = yield* StatisticsRepository;

            const [counter] = yield* transactionViewRepository.countUncategorized(DEFAULT_TRANSACTION_FILTER);
            const inbox = yield* transactionCategorizeInboxRepository.findUncategorizedRows(DEFAULT_TRANSACTION_FILTER);
            const list = yield* transactionViewRepository.getUncategorized(100, DEFAULT_TRANSACTION_FILTER, LanguageEnum.EN);
            const statistics = yield* statisticsRepository.getTransactions(
                { ...DEFAULT_TRANSACTION_FILTER, type: TransactionTypeEnum.EXPENSE, categoryIds: [], excludedCategoryIds: null },
                100,
                LanguageEnum.EN
            );
            const titles = (rows: readonly { readonly title: string }[]) => rows.map(row => row.title).sort();

            expect({
                counter: counter.income + counter.expense,
                inbox: titles(inbox),
                list: titles(list),
                statistics: titles(statistics)
            }).toEqual({
                counter: 2,
                inbox: ['Instalment', 'Plain'],
                list: ['Instalment', 'Plain'],
                statistics: ['Instalment', 'Plain']
            });
        }).pipe(Effect.provide(TestLayer))
    );
});
