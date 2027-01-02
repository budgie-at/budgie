import { SpendingKindEnum, StatisticsRepository } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { getTransactionDisplayTitle } from '../../transaction/utils/get-transaction-display-title.util';

import type {
    LanguageEnum,
    SpendingGroupInterface,
    SpendingMerchantGroupInterface,
    SpendingTotalsInterface,
    SpendingTransactionInterface,
    TransactionFilterInterface,
    TransactionTitleSearchQueryInterface
} from '@budgie/contracts';
import type { FinanceSpendingFiltersInterface } from '@budgie/finance-chat';

export class SpendingQueryService extends Context.Service<SpendingQueryService>()('@budgie/app/SpendingQueryService', {
    make: Effect.gen(function* () {
        const statisticsRepository = yield* StatisticsRepository;

        const pickByKind = <Expense, Income>(kind: SpendingKindEnum, expense: Expense, income: Income) =>
            kind === SpendingKindEnum.EXPENSE ? expense : income;

        const toGroup = (
            entity: { readonly id: number; readonly title: string } | null | undefined,
            { amount, transactionCount }: Pick<SpendingGroupInterface, 'amount' | 'transactionCount'>
        ): SpendingGroupInterface => ({ id: entity?.id ?? null, title: entity?.title ?? null, amount, transactionCount });

        return {
            totals: Effect.fn('SpendingQueryService.totals')(function* (filters: TransactionFilterInterface, defaultInstrumentId: number) {
                const [row] = yield* statisticsRepository.getTotalIncomeAndExpenseQuery(filters, defaultInstrumentId);
                const totals: SpendingTotalsInterface = { income: row.income, expense: row.expense };

                return totals;
            }),

            checkedTotals: (filters: FinanceSpendingFiltersInterface, defaultInstrumentId: number) =>
                Effect.map(statisticsRepository.getFinanceTotalsQuery(filters, defaultInstrumentId, filters.asOf), ([row]) => row),

            byCategory: (
                kind: SpendingKindEnum,
                filters: FinanceSpendingFiltersInterface,
                defaultInstrumentId: number,
                language: LanguageEnum
            ) =>
                Effect.map(
                    pickByKind(
                        kind,
                        statisticsRepository.getExpenseByCategoryQuery(filters, defaultInstrumentId, language, filters.asOf),
                        statisticsRepository.getIncomeByCategoryQuery(filters, defaultInstrumentId, language, filters.asOf)
                    ),
                    (rows): readonly SpendingGroupInterface[] => rows.map(row => toGroup(row.category, row))
                ),

            byTag: (kind: SpendingKindEnum, filters: TransactionFilterInterface, defaultInstrumentId: number) =>
                Effect.map(
                    pickByKind(
                        kind,
                        statisticsRepository.getExpenseByTagQuery(filters, defaultInstrumentId),
                        statisticsRepository.getIncomeByTagQuery(filters, defaultInstrumentId)
                    ),
                    (rows): readonly SpendingGroupInterface[] => rows.map(row => toGroup(row.tag, row))
                ),

            byAccount: (kind: SpendingKindEnum, filters: TransactionFilterInterface, defaultInstrumentId: number) =>
                Effect.map(
                    pickByKind(
                        kind,
                        statisticsRepository.getExpenseByAccountQuery(filters, defaultInstrumentId),
                        statisticsRepository.getIncomeByAccountQuery(filters, defaultInstrumentId)
                    ),
                    (rows): readonly SpendingGroupInterface[] => rows.map(row => toGroup(row.account, row))
                ),

            byMerchant: (kind: SpendingKindEnum, filters: TransactionFilterInterface, defaultInstrumentId: number) =>
                Effect.map(
                    statisticsRepository.getFinanceMerchantsQuery(kind, filters, defaultInstrumentId),
                    (rows): readonly SpendingMerchantGroupInterface[] => {
                        const merchantByKey = new Map<string, SpendingMerchantGroupInterface>();

                        rows.forEach(({ title, amount, transactionCount, isValued }) => {
                            const displayTitle = title.trim();
                            const merchantKey = displayTitle.toLocaleLowerCase();
                            const existing = merchantByKey.get(merchantKey);

                            merchantByKey.set(
                                merchantKey,
                                isDefined(existing)
                                    ? {
                                          ...existing,
                                          isValued: existing.isValued && isValued,
                                          amount: existing.amount + amount,
                                          transactionCount: existing.transactionCount + transactionCount
                                      }
                                    : {
                                          id: null,
                                          title: isNotEmptyString(displayTitle) ? displayTitle : null,
                                          amount,
                                          transactionCount,
                                          isValued
                                      }
                            );
                        });

                        return [...merchantByKey.values()].sort((first, second) => second.amount - first.amount);
                    }
                ),

            largestPurchase: (filters: FinanceSpendingFiltersInterface, defaultInstrumentId: number) =>
                Effect.map(statisticsRepository.getLargestPurchaseQuery(filters, defaultInstrumentId, filters.asOf), rows => rows.at(0)),

            findTransactions: (query: TransactionTitleSearchQueryInterface) =>
                Effect.map(statisticsRepository.findTransactionsByTitleQuery(query), (rows): readonly SpendingTransactionInterface[] =>
                    rows.map(row => ({
                        transactionId: row.transactionId,
                        type: row.type,
                        operatedAt: row.operatedAt,
                        title: getTransactionDisplayTitle(row),
                        categoryTitle: row.categoryTitle,
                        amount: row.amount,
                        baseAmount: row.instrumentId === query.defaultInstrumentId ? null : row.baseAmount,
                        instrument: {
                            id: row.instrumentId,
                            code: row.instrumentCode,
                            symbol: row.instrumentSymbol,
                            type: row.instrumentType
                        }
                    }))
                )
        };
    })
}) {
    static readonly layer = Layer.effect(SpendingQueryService, SpendingQueryService.make).pipe(Layer.provide([StatisticsRepository.layer]));
}
