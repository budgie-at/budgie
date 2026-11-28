import { StatisticsRepository } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { getEnableBankingTransactionDisplayTitle } from '../../transaction/utils/get-enable-banking-transaction-display-title.util';
import { SpendingKindEnum } from '../enum/spending-kind.enum';

import type { SpendingGroupInterface } from '../interface/spending-group.interface';
import type { SpendingTotalsInterface } from '../interface/spending-totals.interface';
import type { SpendingTransactionInterface } from '../interface/spending-transaction.interface';
import type { LanguageEnum, TransactionFilterInterface, TransactionTitleSearchQueryInterface } from '@budgie/contracts';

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
                const totals: SpendingTotalsInterface = { income: row?.income ?? 0, expense: row?.expense ?? 0 };

                return totals;
            }),

            byCategory: (
                kind: SpendingKindEnum,
                filters: TransactionFilterInterface,
                defaultInstrumentId: number,
                language: LanguageEnum
            ) =>
                Effect.map(
                    pickByKind(
                        kind,
                        statisticsRepository.getExpenseByCategoryQuery(filters, defaultInstrumentId, language),
                        statisticsRepository.getIncomeByCategoryQuery(filters, defaultInstrumentId, language)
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
                    pickByKind(
                        kind,
                        statisticsRepository.getExpenseByMerchantQuery(filters, defaultInstrumentId),
                        statisticsRepository.getIncomeByMerchantQuery(filters, defaultInstrumentId)
                    ),
                    (rows): readonly SpendingGroupInterface[] => {
                        const merchantByKey = new Map<string, SpendingGroupInterface>();

                        rows.forEach(({ title, isCommentTitle, externalSource, amount, transactionCount }) => {
                            const displayTitle = getEnableBankingTransactionDisplayTitle({
                                title,
                                comment: isCommentTitle === 1 ? title : '',
                                externalSource
                            }).trim();
                            const merchantKey = displayTitle.toLocaleLowerCase();
                            const existing = merchantByKey.get(merchantKey);

                            merchantByKey.set(
                                merchantKey,
                                isDefined(existing)
                                    ? {
                                          ...existing,
                                          amount: existing.amount + amount,
                                          transactionCount: existing.transactionCount + transactionCount
                                      }
                                    : { id: null, title: isNotEmptyString(displayTitle) ? displayTitle : null, amount, transactionCount }
                            );
                        });

                        return [...merchantByKey.values()].sort((first, second) => second.amount - first.amount);
                    }
                ),

            findTransactions: (query: TransactionTitleSearchQueryInterface) =>
                Effect.map(statisticsRepository.findTransactionsByTitleQuery(query), (rows): readonly SpendingTransactionInterface[] =>
                    rows.map(row => ({
                        transactionId: row.transactionId,
                        type: row.type,
                        operatedAt: row.operatedAt,
                        title: getEnableBankingTransactionDisplayTitle(row),
                        categoryTitle: row.categoryTitle,
                        amount: row.amount,
                        baseAmount: row.instrumentId === query.defaultInstrumentId ? null : row.baseAmount,
                        instrument: { id: row.instrumentId, code: row.instrumentCode, symbol: row.instrumentSymbol }
                    }))
                )
        };
    })
}) {
    static readonly layer = Layer.effect(SpendingQueryService, SpendingQueryService.make).pipe(Layer.provide([StatisticsRepository.layer]));
}
