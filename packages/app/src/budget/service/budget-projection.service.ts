import {
    BudgetCategoryLimitRepository,
    BudgetCommittedSourceKindEnum,
    BudgetFundSpendService,
    BudgetPeriodSnapshotRepository,
    BudgetRepository,
    BudgetSinkingFundRepository,
    applyFundDraws,
    buildPeriodMonths,
    computeBudgetProjection,
    computeEffectiveLimits,
    computeExpectedIncome,
    computeFundReservations,
    computeIncomeReceived,
    computeSpent,
    resolveBudgetOverallLimit,
    toBudgetCurrencyEntries
} from '@budgie/budget';
import {
    AccountRepository,
    BudgetKindEnum,
    BudgetLimitSourceEnum,
    CategoryRepository,
    InstallmentPlanRepository,
    InstrumentRepository,
    LanguageEnum,
    RecurringSeriesKindEnum,
    SettingsRepository
} from '@budgie/contracts';
import { ExchangeRateRepository } from '@budgie/market';
import { RecurringService } from '@budgie/recurring';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isNotEmptyArray, isPositiveNumber } from '@rnw-community/shared';

import { resolveBudgetWindow } from '../utils/resolve-budget-window.util';

import type { BudgetProjectionSourceInterface } from '../interface/budget-projection-source.interface';
import type { BudgetCommittedSourceInterface, BudgetPeriodWindowInterface, BudgetUpcomingChargeInterface } from '@budgie/budget';
import type { BudgetEntityInterface } from '@budgie/contracts';
import type { RecurringCalendarDataInterface } from '@budgie/recurring';

export class BudgetProjectionService extends Context.Service<BudgetProjectionService>()('@budgie/app/BudgetProjectionService', {
    make: Effect.gen(function* () {
        const accountRepository = yield* AccountRepository;
        const budgetCategoryLimitRepository = yield* BudgetCategoryLimitRepository;
        const budgetFundSpendService = yield* BudgetFundSpendService;
        const budgetPeriodSnapshotRepository = yield* BudgetPeriodSnapshotRepository;
        const budgetRepository = yield* BudgetRepository;
        const budgetSinkingFundRepository = yield* BudgetSinkingFundRepository;
        const categoryRepository = yield* CategoryRepository;
        const exchangeRateRepository = yield* ExchangeRateRepository;
        const installmentPlanRepository = yield* InstallmentPlanRepository;
        const instrumentRepository = yield* InstrumentRepository;
        const recurringService = yield* RecurringService;
        const settingsRepository = yield* SettingsRepository;

        const installmentCadenceDays = 30;

        const findRate = Effect.fnUntraced(function* (fromInstrumentId: number | null, budgetInstrumentId: number) {
            if (!isDefined(fromInstrumentId) || fromInstrumentId === budgetInstrumentId) {
                return 1;
            }

            const exchangeRate = yield* exchangeRateRepository.findByBaseAndQuoteIds(fromInstrumentId, budgetInstrumentId);

            return exchangeRate?.rate ?? null;
        });

        const resolveDefaultInstrumentRate = Effect.fnUntraced(function* (budgetInstrumentId: number) {
            const { defaultInstrumentId } = yield* settingsRepository.getSettings();

            return yield* findRate(defaultInstrumentId, budgetInstrumentId);
        });

        const toRecurringCharges = (
            month: Date,
            calendar: RecurringCalendarDataInterface,
            rate: number | null
        ): BudgetUpcomingChargeInterface[] =>
            [...calendar.forecastedEntriesByDay.values()].flat().map(entry => ({
                date: new Date(month.getFullYear(), month.getMonth(), entry.dayOfMonth),
                amount: Math.round(entry.latestAmount * (rate ?? 1)),
                hasRate: entry.hasRate && isPositiveNumber(rate),
                categoryId: entry.categoryId,
                title: entry.title,
                source: { kind: BudgetCommittedSourceKindEnum.RECURRING, id: entry.seriesId },
                cadenceDays: entry.periodDays
            }));

        const buildRecurringProjection = (
            periodMonths: readonly Date[],
            calendars: readonly RecurringCalendarDataInterface[],
            rate: number | null
        ) => {
            const postedEntries = calendars.flatMap(calendar => [...calendar.entriesByDay.values()].flat());

            return {
                seriesIdByTransactionId: new Map(
                    postedEntries.flatMap(entry =>
                        isDefined(entry.latestTransactionId) ? [[entry.latestTransactionId, entry.seriesId] as const] : []
                    )
                ),
                charges: calendars.flatMap((calendar, index) => toRecurringCharges(periodMonths[index], calendar, rate))
            };
        };

        const loadRecurringContext = Effect.fnUntraced(function* (
            window: BudgetPeriodWindowInterface,
            now: Date,
            budgetInstrumentId: number,
            kinds: readonly RecurringSeriesKindEnum[]
        ) {
            if (!isNotEmptyArray(kinds)) {
                return { rate: 1, calendarsByKind: new Map<RecurringSeriesKindEnum, RecurringCalendarDataInterface[]>() };
            }

            const periodMonths = buildPeriodMonths(window);
            const monthInputs = periodMonths.map(month => ({ year: month.getFullYear(), month: month.getMonth() }));

            return yield* Effect.all(
                {
                    rate: resolveDefaultInstrumentRate(budgetInstrumentId),
                    calendarsByKind: recurringService.calendarMonthsByKind(monthInputs, now, kinds)
                },
                { concurrency: 'unbounded' }
            );
        });

        const loadInstallmentCharges = Effect.fnUntraced(function* (budgetInstrumentId: number) {
            const accounts = yield* accountRepository.findActiveInstallmentAccounts;
            const schedulesByAccountId = yield* installmentPlanRepository.getSchedulesForAccounts(accounts);
            const activePlans = accounts.flatMap(account => {
                const schedule = schedulesByAccountId.get(account.id);

                return isDefined(schedule) && isDefined(schedule.nextDueAt) && isPositiveNumber(schedule.nextAmount)
                    ? [{ account, schedule, nextDueAt: schedule.nextDueAt, nextAmount: schedule.nextAmount }]
                    : [];
            });

            if (!isNotEmptyArray(activePlans)) {
                return [];
            }

            const hasForeignInstrument = activePlans.some(
                plan => isDefined(plan.schedule.instrumentId) && plan.schedule.instrumentId !== budgetInstrumentId
            );
            const pairs = hasForeignInstrument ? yield* exchangeRateRepository.findAllPairs : [];
            const rateByInstrumentId = new Map(
                pairs.flatMap(pair => (pair.quoteInstrumentId === budgetInstrumentId ? [[pair.baseInstrumentId, pair.rate] as const] : []))
            );

            return activePlans.map(({ account, schedule, nextDueAt, nextAmount }): BudgetUpcomingChargeInterface => {
                const rate =
                    isDefined(schedule.instrumentId) && schedule.instrumentId !== budgetInstrumentId
                        ? rateByInstrumentId.get(schedule.instrumentId)
                        : 1;

                return {
                    date: nextDueAt,
                    amount: Math.round(nextAmount * (rate ?? 1)),
                    hasRate: isPositiveNumber(rate),
                    categoryId: null,
                    title: account.title,
                    source: { kind: BudgetCommittedSourceKindEnum.INSTALLMENT, id: account.id },
                    cadenceDays: installmentCadenceDays
                };
            });
        });

        const resolveCommittedSource = (
            installmentAccountId: number | undefined,
            seriesId: number | undefined
        ): BudgetCommittedSourceInterface | null => {
            if (isDefined(installmentAccountId)) {
                return { kind: BudgetCommittedSourceKindEnum.INSTALLMENT, id: installmentAccountId };
            }

            return isDefined(seriesId) ? { kind: BudgetCommittedSourceKindEnum.RECURRING, id: seriesId } : null;
        };

        const loadExpectedIncome = Effect.fnUntraced(function* (
            window: BudgetPeriodWindowInterface,
            now: Date,
            budgetInstrumentId: number
        ) {
            const periodMonths = buildPeriodMonths(window);
            const { rate, calendarsByKind } = yield* loadRecurringContext(window, now, budgetInstrumentId, [
                RecurringSeriesKindEnum.INCOME
            ]);
            const calendars = calendarsByKind.get(RecurringSeriesKindEnum.INCOME) ?? [];

            return computeExpectedIncome(
                periodMonths.map((month, index) => ({ month, calendar: calendars[index] })),
                window,
                rate
            ).amount;
        });

        const loadInputs = Effect.fn('BudgetProjectionService.loadInputs')(function* (budget: BudgetProjectionSourceInterface, now: Date) {
            const window = resolveBudgetWindow(budget, now);
            const projectionNow = now.getTime() < window.periodStart.getTime() ? window.periodStart : now;
            const isEvent = budget.kind === BudgetKindEnum.EVENT;
            const needsExpectedIncome = budget.limitSource === BudgetLimitSourceEnum.INCOME_EXPECTED;
            const recurringKinds: RecurringSeriesKindEnum[] = [
                ...(isEvent ? [] : [RecurringSeriesKindEnum.EXPENSE]),
                ...(needsExpectedIncome ? [RecurringSeriesKindEnum.INCOME] : [])
            ];
            const periodMonths = buildPeriodMonths(window);

            const {
                categoryLimits,
                recentSnapshots,
                receivedEntries,
                installmentPayments,
                installmentCharges,
                spentContext,
                recurringContext
            } = yield* Effect.all(
                {
                    categoryLimits: budgetCategoryLimitRepository.getByBudget(budget.id),
                    recentSnapshots: isEvent ? Effect.succeed([]) : budgetPeriodSnapshotRepository.findRecent(budget.id, 1),
                    receivedEntries:
                        budget.limitSource === BudgetLimitSourceEnum.FIXED
                            ? Effect.succeed([])
                            : budgetRepository.findIncomeReceivedEntries(
                                  window.periodStart,
                                  window.nextPeriodStart,
                                  budget.instrumentId,
                                  budget.id
                              ),
                    installmentPayments: isEvent
                        ? Effect.succeed([])
                        : budgetRepository.findInstallmentPayments(window.periodStart, window.nextPeriodStart, budget.id),
                    installmentCharges: isEvent ? Effect.succeed([]) : loadInstallmentCharges(budget.instrumentId),
                    spentContext: isEvent
                        ? budgetRepository.findEventSpentEntries(window.periodStart, window.nextPeriodStart, budget).pipe(
                              Effect.map(rows => ({
                                  funds: [],
                                  entries: toBudgetCurrencyEntries(rows, budget.instrumentId),
                                  unvaluedCategoryIds: rows.filter(row => !row.hasRate).map(row => row.categoryId),
                                  grossEntries: []
                              }))
                          )
                        : budgetSinkingFundRepository.getByBudget(budget.id).pipe(
                              Effect.flatMap(loadedFunds =>
                                  budgetFundSpendService
                                      .findSpentWithDrawsAgainst(budget, loadedFunds, window.periodStart, window.nextPeriodStart)
                                      .pipe(
                                          Effect.map(({ entries, draws, unvaluedCategoryIds }) => ({
                                              unvaluedCategoryIds,
                                              funds: loadedFunds,
                                              entries: applyFundDraws(entries, draws),
                                              grossEntries: entries
                                          }))
                                      )
                              )
                          ),
                    recurringContext: loadRecurringContext(window, now, budget.instrumentId, recurringKinds)
                },
                { concurrency: 'unbounded' }
            );

            const { funds, entries: spentEntries, grossEntries } = spentContext;

            const received =
                budget.limitSource === BudgetLimitSourceEnum.FIXED ? 0 : computeIncomeReceived(receivedEntries, budget.instrumentId);
            const expectedIncomeCalendars = recurringContext.calendarsByKind.get(RecurringSeriesKindEnum.INCOME) ?? [];
            const expected = needsExpectedIncome
                ? computeExpectedIncome(
                      periodMonths.map((month, index) => ({ month, calendar: expectedIncomeCalendars[index] })),
                      window,
                      recurringContext.rate
                  )
                : { amount: 0, hasRate: true };
            const overallLimit = resolveBudgetOverallLimit(budget.limitSource, budget.overallLimit, received, expected.amount);
            const effectiveLimits = computeEffectiveLimits(
                recentSnapshots[0],
                { overallLimit, otherLimit: budget.otherLimit },
                categoryLimits
            );
            const installmentAccountIdByTransactionId = new Map(
                installmentPayments.map(payment => [payment.transactionId, payment.installmentAccountId] as const)
            );
            const recurring = isEvent
                ? { seriesIdByTransactionId: new Map<number, number>(), charges: [] }
                : buildRecurringProjection(
                      periodMonths,
                      recurringContext.calendarsByKind.get(RecurringSeriesKindEnum.EXPENSE) ?? [],
                      recurringContext.rate
                  );
            const { reservations, upcomingCharges } = computeFundReservations(funds, window, budget, {
                periodEntries: grossEntries,
                upcomingCharges: [...recurring.charges, ...installmentCharges]
            });

            const input = {
                periodStart: window.periodStart,
                nextPeriodStart: window.nextPeriodStart,
                now: projectionNow,
                overallLimit: effectiveLimits.overallLimit,
                otherLimit: effectiveLimits.otherLimit,
                categoryLimits: effectiveLimits.categoryLimits,
                entries: spentEntries.map(entry => ({
                    amount: entry.amount,
                    categoryId: entry.categoryId,
                    operatedAt: entry.operatedAt,
                    committedSource: resolveCommittedSource(
                        installmentAccountIdByTransactionId.get(entry.transactionId),
                        recurring.seriesIdByTransactionId.get(entry.transactionId)
                    )
                })),
                upcomingCharges,
                reservations
            };

            return {
                input,
                hasIncomeRates: expected.hasRate && receivedEntries.every(entry => entry.hasRate),
                unvaluedCategoryIds: spentContext.unvaluedCategoryIds
            };
        });

        const project = Effect.fn('BudgetProjectionService.project')(function* (budget: BudgetProjectionSourceInterface, now: Date) {
            const { input, hasIncomeRates, unvaluedCategoryIds } = yield* loadInputs(budget, now);
            const projection = computeBudgetProjection(input);

            return {
                ...projection,
                hasIncomeRates,
                unvaluedCategoryIds: [
                    ...unvaluedCategoryIds,
                    ...projection.upcomingCharges.filter(charge => charge.hasRate === false).map(charge => charge.categoryId)
                ]
            };
        });

        return {
            loadInputs,
            project,
            projectActiveMainWidget: Effect.fn('BudgetProjectionService.projectActiveMainWidget')(function* (language: LanguageEnum) {
                const budget = yield* budgetRepository.findMain;

                if (!isDefined(budget)) {
                    return null;
                }

                const now = yield* DateTime.nowAsDate;
                const { projection, instrument } = yield* Effect.all(
                    {
                        projection: project(budget, now),
                        instrument: instrumentRepository.findById(budget.instrumentId)
                    },
                    { concurrency: 'unbounded' }
                );
                const categoryIds = projection.categories.map(category => category.categoryId);
                const categories = isNotEmptyArray(categoryIds) ? yield* categoryRepository.findByIdsLocalized(categoryIds, language) : [];

                return {
                    budget,
                    projection,
                    instrument: instrument ?? null,
                    categoryTitlesById: Object.fromEntries(categories.map(category => [category.id, category.title]))
                };
            }),
            projectEvents: Effect.fn('BudgetProjectionService.projectEvents')(function* (now: Date) {
                const events = yield* budgetRepository.findActiveEvents(now);

                return yield* Effect.forEach(
                    events,
                    (event: BudgetEntityInterface) => Effect.map(project(event, now), projection => ({ budget: event, projection })),
                    { concurrency: 'unbounded' }
                );
            }),
            spent: Effect.fn('BudgetProjectionService.spent')(function* (budget: BudgetProjectionSourceInterface, now: Date) {
                const window = resolveBudgetWindow(budget, now);

                if (budget.kind === BudgetKindEnum.EVENT) {
                    const eventEntries = yield* budgetRepository.findEventSpentEntries(window.periodStart, window.nextPeriodStart, budget);

                    return computeSpent(toBudgetCurrencyEntries(eventEntries, budget.instrumentId), budget.instrumentId);
                }

                const funds = yield* budgetSinkingFundRepository.getByBudget(budget.id);

                if (isEmptyArray(funds)) {
                    return yield* budgetRepository.findBudgetSpentByCategory(
                        window.periodStart,
                        window.nextPeriodStart,
                        budget.instrumentId,
                        budget.id
                    );
                }

                const { entries, draws } = yield* budgetFundSpendService.findSpentWithDrawsAgainst(
                    budget,
                    funds,
                    window.periodStart,
                    window.nextPeriodStart
                );

                return computeSpent(applyFundDraws(entries, draws), budget.instrumentId);
            }),
            expectedIncome: Effect.fn('BudgetProjectionService.expectedIncome')(function* (
                budget: BudgetProjectionSourceInterface,
                now: Date
            ) {
                return yield* loadExpectedIncome(resolveBudgetWindow(budget, now), now, budget.instrumentId);
            })
        };
    })
}) {
    static readonly layer = Layer.effect(BudgetProjectionService, BudgetProjectionService.make).pipe(
        Layer.provide([
            AccountRepository.layer,
            BudgetCategoryLimitRepository.layer,
            BudgetFundSpendService.layer,
            BudgetPeriodSnapshotRepository.layer,
            BudgetRepository.layer,
            BudgetSinkingFundRepository.layer,
            CategoryRepository.layer,
            ExchangeRateRepository.layer,
            InstallmentPlanRepository.layer,
            InstrumentRepository.layer,
            RecurringService.layer,
            SettingsRepository.layer
        ])
    );
}
