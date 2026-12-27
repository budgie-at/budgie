import {
    AccountRepository,
    AccountTypeEnum,
    CategoryRepository,
    DEFAULT_TRANSACTION_FILTER,
    InstrumentTypeEnum,
    LanguageEnum,
    SettingsRepository,
    SpendingKindEnum,
    convertFromMicroUnits,
    logAndContinue
} from '@budgie/contracts';
import { setupI18n } from '@lingui/core';
import { msg, plural } from '@lingui/core/macro';
import { addDays } from 'date-fns/addDays';
import { endOfMonth } from 'date-fns/endOfMonth';
import { format } from 'date-fns/format';
import { startOfMonth } from 'date-fns/startOfMonth';
import * as Cause from 'effect/Cause';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as FiberSet from 'effect/FiberSet';
import * as Layer from 'effect/Layer';
import * as Ref from 'effect/Ref';
import * as Semaphore from 'effect/Semaphore';
import * as Stream from 'effect/Stream';
import * as AppIntents from 'expo-app-intents';
import { Platform } from 'react-native';

import { isDefined, isNotEmptyArray, isNotEmptyString, isPositiveNumber } from '@rnw-community/shared';

import { FINANCIAL_SNAPSHOT_TABLES } from '../../@generic/drizzle/constant/financial-snapshot-tables.constant';
import { DatabaseChangeService } from '../../@generic/drizzle/service/database-change.service';
import { NativeCallError } from '../../@generic/error/native-call.error';
import { encodeJson } from '../../@generic/utils/encode-json.util';
import { BUDGET_PACE_STATUS_LABEL } from '../../budget/constant/budget-pace-status-label.constant';
import { BalanceQueryService } from '../../finance-query/service/balance-query.service';
import { BudgetStatusQueryService } from '../../finance-query/service/budget-status-query.service';
import { RecurringQueryService } from '../../finance-query/service/recurring-query.service';
import { SpendingQueryService } from '../../finance-query/service/spending-query.service';
import { DEFAULT_DECIMAL_PLACES } from '../../i18n/constant/default-decimal-places.constant';
import { formatSymbolAmount } from '../../i18n/utils/format-symbol-amount.util';
import { i18nLoadLanguageMessages } from '../../i18n/utils/i18n.util';
import { languageToLocale } from '../../i18n/utils/language-to-locale.util';
import { roundHalfExpand } from '../../market-data/utils/round-half-expand.util';
import { DEFAULT_INSTRUMENT } from '../../settings/constants/default-instrument.constant';
import { SiriCatalogKindEnum } from '../enum/siri-catalog-kind.enum';
import { SiriMetadataKeyEnum } from '../enum/siri-metadata-key.enum';

import type { SiriAnswerContextInterface } from '../interface/siri-answer-context.interface';
import type { BudgetProjectionScopeInterface } from '@budgie/budget';
import type { AccountEntityInterface, SpendingGroupInterface, TransactionFilterInterface } from '@budgie/contracts';
import type { AppIntentEntity } from 'expo-app-intents';

export class SiriCatalogService extends Context.Service<SiriCatalogService>()('@budgie/app/SiriCatalogService', {
    make: Effect.gen(function* () {
        const settingsRepository = yield* SettingsRepository;
        const accountRepository = yield* AccountRepository;
        const categoryRepository = yield* CategoryRepository;
        const spendingQueryService = yield* SpendingQueryService;
        const balanceQueryService = yield* BalanceQueryService;
        const budgetStatusQueryService = yield* BudgetStatusQueryService;
        const recurringQueryService = yield* RecurringQueryService;
        const databaseChangeService = yield* DatabaseChangeService;
        const upcomingDays = 7;
        const minPublishCooldownMs = 30_000;
        const summaryId = 'summary';
        const answerKinds = [SiriCatalogKindEnum.ACCOUNT_ANSWER, SiriCatalogKindEnum.CATEGORY_ANSWER, SiriCatalogKindEnum.SUMMARY];
        const lockedMetadataKeys = new Set<string>([
            SiriMetadataKeyEnum.MONTH_KEY,
            SiriMetadataKeyEnum.AS_OF,
            SiriMetadataKeyEnum.REFRESH,
            SiriMetadataKeyEnum.LOCKED,
            SiriMetadataKeyEnum.UNAVAILABLE
        ]);
        const publishSemaphore = yield* Semaphore.make(1);
        const isLockForced = yield* Ref.make(false);
        const dirtyVersion = yield* Ref.make(1);
        const publishedVersion = yield* Ref.make(0);
        const lastPublishedAt = yield* Ref.make<number | null>(null);
        const lastPublishedDateKey = yield* Ref.make<string | null>(null);
        const lastPublishedCatalogKey = yield* Ref.make<string | null>(null);
        const isStarted = yield* Ref.make(false);
        const forkFiberSet = yield* FiberSet.make();
        const runFork = yield* FiberSet.runtime(forkFiberSet)();

        const ensureStarted = Effect.fnUntraced(function* () {
            if (Platform.OS !== 'ios' || (yield* Ref.getAndSet(isStarted, true))) {
                return;
            }

            runFork(
                databaseChangeService.changes.pipe(
                    Stream.filter(changedTables => changedTables.some(table => FINANCIAL_SNAPSHOT_TABLES.has(table))),
                    Stream.runForEach(() => Ref.update(dirtyVersion, version => version + 1))
                )
            );
        });

        const markPublished = Effect.fnUntraced(function* (version: number, now: Date) {
            yield* Ref.set(publishedVersion, version);
            yield* Ref.set(lastPublishedAt, now.getTime());
            yield* Ref.set(lastPublishedDateKey, format(now, 'yyyy-MM-dd'));
        });

        const formatAmount = (microAmount: number, symbol: string, context: SiriAnswerContextInterface): string =>
            formatSymbolAmount(convertFromMicroUnits(microAmount), symbol, context.formatNumber);

        const buildMetadata = (
            answers: Partial<Record<SiriMetadataKeyEnum, string>>,
            context: SiriAnswerContextInterface
        ): Partial<Record<SiriMetadataKeyEnum, string>> => ({ ...context.metadata, ...(!context.isLocked && answers) });

        const sumByCategory = (groups: readonly SpendingGroupInterface[]) =>
            new Map(groups.flatMap(group => (isDefined(group.id) ? [[group.id, group.amount] as const] : [])));

        const buildBudgetAnswer = (
            label: string,
            { spent, limit }: Pick<BudgetProjectionScopeInterface, 'spent' | 'limit'>,
            symbol: string,
            context: SiriAnswerContextInterface
        ) => {
            const formattedSpent = formatAmount(spent, symbol, context);
            const formattedLimit = formatAmount(limit, symbol, context);

            if (spent > limit) {
                const formattedOver = formatAmount(spent - limit, symbol, context);

                return context.i18n._(msg`${label}: ${formattedSpent} spent, ${formattedOver} over the ${formattedLimit} limit.`);
            }

            const formattedLeft = formatAmount(limit - spent, symbol, context);

            return context.i18n._(msg`${label}: ${formattedSpent} of ${formattedLimit} spent, ${formattedLeft} left.`);
        };

        const loadUpcomingAnswer = Effect.fn('SiriCatalogService.loadUpcomingAnswer')(function* (context: SiriAnswerContextInterface) {
            const charges = yield* recurringQueryService.upcoming(context.now, upcomingDays);

            if (!isNotEmptyArray(charges)) {
                return context.i18n._(msg`No recurring charges are due in the next 7 days.`);
            }

            const formattedTotal = formatAmount(
                charges.reduce((total, charge) => total + charge.amount, 0),
                context.instrument.symbol,
                context
            );
            const chargeList = charges
                .map(({ title, amount, date }) => {
                    const formattedAmount = formatAmount(amount, context.instrument.symbol, context);
                    const formattedDate = context.dateFormat.format(date);

                    return context.i18n._(msg`${title} ${formattedAmount} on ${formattedDate}`);
                })
                .join(', ');

            return context.i18n._(
                msg({
                    message: plural(charges.length, {
                        one: `# charge is due in the next 7 days, ${formattedTotal} in total: ${chargeList}.`,
                        other: `# charges are due in the next 7 days, ${formattedTotal} in total: ${chargeList}.`
                    })
                })
            );
        });

        const buildContext = Effect.fn('SiriCatalogService.buildContext')(function* () {
            const settings = yield* settingsRepository.findSettings;
            const language = settings?.language ?? LanguageEnum.EN;
            const messages = yield* Effect.orDie(i18nLoadLanguageMessages(language));
            const locale = languageToLocale(language);
            const decimalPlaces = (settings?.showCents ?? true) ? DEFAULT_DECIMAL_PLACES : 0;
            const now = yield* DateTime.nowAsDate;
            const isLocked = (settings?.isPinEnabled ?? false) || (yield* Ref.get(isLockForced));
            const numberFormat = new Intl.NumberFormat(locale, {
                minimumFractionDigits: decimalPlaces,
                maximumFractionDigits: decimalPlaces
            });
            const context: SiriAnswerContextInterface = {
                i18n: setupI18n({ locale: language, messages: { [language]: messages } }),
                language,
                instrument: settings?.defaultInstrument ?? DEFAULT_INSTRUMENT,
                formatNumber: value => numberFormat.format(roundHalfExpand(value, decimalPlaces)),
                dateFormat: new Intl.DateTimeFormat(locale, { weekday: 'long', month: 'long', day: 'numeric' }),
                now,
                isLocked,
                metadata: {
                    [SiriMetadataKeyEnum.MONTH_KEY]: format(now, 'yyyy-MM'),
                    [SiriMetadataKeyEnum.AS_OF]: format(now, 'yyyy-MM-dd'),
                    ...(isLocked && { [SiriMetadataKeyEnum.IS_LOCKED]: 'true' })
                }
            };

            return context;
        });

        const callNative = <A>(call: () => Promise<A>) => Effect.tryPromise({ try: call, catch: cause => NativeCallError.make({ cause }) });

        const publishCatalog = (kind: SiriCatalogKindEnum, records: readonly AppIntentEntity[]) =>
            callNative(() => AppIntents.setEntityCatalogAsync(kind, [...records]));

        const publishCatalogSafe = (kind: SiriCatalogKindEnum, records: readonly AppIntentEntity[]) =>
            publishCatalog(kind, records).pipe(
                Effect.as(true),
                Effect.catchCause(cause => (Cause.hasInterruptsOnly(cause) ? Effect.interrupt : Effect.as(Effect.logError(cause), false)))
            );

        const toTitleRecord = ({ id, title }: Pick<AccountEntityInterface, 'id' | 'title'>) => ({ id: String(id), title });

        const buildWalletAccountRecords = Effect.fn('SiriCatalogService.buildWalletAccountRecords')(function* () {
            const accounts = yield* accountRepository.getAllActiveAccounts;

            return accounts.filter(account => account.isActive).map(toTitleRecord);
        });

        const publishWalletAccounts = Effect.fn('SiriCatalogService.publishWalletAccounts')(function* () {
            const records = yield* buildWalletAccountRecords();

            yield* publishCatalog(SiriCatalogKindEnum.WALLET_ACCOUNT, records);
            yield* Ref.set(lastPublishedCatalogKey, null);
        });

        const buildAccountAnswerRecords = Effect.fn('SiriCatalogService.buildAccountAnswerRecords')(function* (
            context: SiriAnswerContextInterface
        ) {
            const accounts = yield* balanceQueryService.accounts(context.instrument.id);

            return accounts
                .filter(({ isActive }) => isActive)
                .map(account => {
                    const accountTitle = account.title;
                    const formattedBalance = formatAmount(account.balance, account.instrument.symbol, context);
                    const hasBalanceAnswer = account.type !== AccountTypeEnum.DEBT && account.instrument.type !== InstrumentTypeEnum.CRYPTO;

                    return {
                        ...toTitleRecord(account),
                        metadata: buildMetadata(
                            {
                                ...(hasBalanceAnswer && {
                                    [SiriMetadataKeyEnum.BALANCE]: context.i18n._(msg`Your ${accountTitle} balance is ${formattedBalance}.`)
                                })
                            },
                            context
                        )
                    };
                });
        });

        const buildCategoryRecords = Effect.fn('SiriCatalogService.buildCategoryRecords')(function* (context: SiriAnswerContextInterface) {
            const monthStart = startOfMonth(context.now);
            const lastMonthStart = startOfMonth(addDays(monthStart, -1));
            const expenseByCategory = (date: TransactionFilterInterface['date']) =>
                spendingQueryService.byCategory(
                    SpendingKindEnum.EXPENSE,
                    { ...DEFAULT_TRANSACTION_FILTER, date },
                    context.instrument.id,
                    context.language
                );
            const [allCategories, thisMonthRows, lastMonthRows] = yield* Effect.all(
                [
                    categoryRepository.findAllNonSystemLocalized(context.language),
                    expenseByCategory({ from: monthStart, to: null }),
                    expenseByCategory({ from: lastMonthStart, to: endOfMonth(lastMonthStart) })
                ],
                { concurrency: 'unbounded' }
            );
            const categories = allCategories.filter(category => isNotEmptyString(category.title.trim()));
            const thisMonthSpent = sumByCategory(thisMonthRows);
            const lastMonthSpent = sumByCategory(lastMonthRows);

            return {
                categories: categories.map(toTitleRecord),
                categoryAnswers: categories.map(category => {
                    const { id, title } = category;
                    const formattedThisMonth = formatAmount(thisMonthSpent.get(id) ?? 0, context.instrument.symbol, context);
                    const formattedLastMonth = formatAmount(lastMonthSpent.get(id) ?? 0, context.instrument.symbol, context);

                    return {
                        ...toTitleRecord(category),
                        metadata: buildMetadata(
                            {
                                [SiriMetadataKeyEnum.THIS_MONTH]: context.i18n._(
                                    msg`You spent ${formattedThisMonth} on ${title} this month.`
                                ),
                                [SiriMetadataKeyEnum.LAST_MONTH]: context.i18n._(
                                    msg`You spent ${formattedLastMonth} on ${title} last month.`
                                )
                            },
                            context
                        )
                    };
                })
            };
        });

        const buildSummaryRecords = Effect.fn('SiriCatalogService.buildSummaryRecords')(function* (context: SiriAnswerContextInterface) {
            const [accounts, netWorth] = yield* Effect.all(
                [accountRepository.getAllActiveAccounts, balanceQueryService.netWorth(context.instrument.id)],
                { concurrency: 'unbounded' }
            );
            const budget = (yield* logAndContinue(budgetStatusQueryService.main(context.now))) ?? null;
            const upcomingAnswer = (yield* logAndContinue(loadUpcomingAnswer(context))) ?? null;
            const formattedNetWorth = formatAmount(netWorth, context.instrument.symbol, context);

            return [
                {
                    id: summaryId,
                    title: context.i18n._(msg`Budgie`),
                    metadata: {
                        ...buildMetadata(
                            {
                                ...(isNotEmptyArray(accounts) && {
                                    [SiriMetadataKeyEnum.NET_WORTH]: context.i18n._(msg`Your net worth is ${formattedNetWorth}.`)
                                }),
                                ...(isDefined(budget) &&
                                    isPositiveNumber(budget.projection.overall.limit) && {
                                        [SiriMetadataKeyEnum.BUDGET]: buildBudgetAnswer(
                                            context.i18n._(BUDGET_PACE_STATUS_LABEL[budget.projection.overall.status]),
                                            budget.projection.overall,
                                            budget.symbol,
                                            context
                                        )
                                    }),
                                ...(isNotEmptyString(upcomingAnswer) && { [SiriMetadataKeyEnum.UPCOMING]: upcomingAnswer })
                            },
                            context
                        ),
                        [SiriMetadataKeyEnum.REFRESH]: context.i18n._(msg`Open Budgie to refresh.`),
                        [SiriMetadataKeyEnum.LOCKED]: context.i18n._(msg`Unlock Budgie to see this.`),
                        [SiriMetadataKeyEnum.UNAVAILABLE]: context.i18n._(msg`This isn’t available in Budgie yet.`)
                    }
                }
            ];
        });

        const sanitizeCatalog = Effect.fn('SiriCatalogService.sanitizeCatalog')(function* (kind: SiriCatalogKindEnum) {
            const records = yield* callNative(() => AppIntents.getEntityCatalogAsync(kind));

            yield* publishCatalog(
                kind,
                records.map(record => ({
                    ...record,
                    metadata: {
                        ...Object.fromEntries(Object.entries(record.metadata ?? {}).filter(([key]) => lockedMetadataKeys.has(key))),
                        [SiriMetadataKeyEnum.IS_LOCKED]: 'true'
                    }
                }))
            );
        });

        const logAndNull = <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A | null, never, R> =>
            Effect.catchCause(effect, cause =>
                Cause.hasInterruptsOnly(cause) ? Effect.interrupt : Effect.as(Effect.logError(cause), null)
            );

        const publishCatalogs = Effect.fn('SiriCatalogService.publishCatalogs')(function* () {
            if (Platform.OS !== 'ios') {
                return;
            }

            const walletAccounts = yield* logAndNull(buildWalletAccountRecords());
            const context = yield* buildContext();
            const accountAnswers = yield* logAndNull(buildAccountAnswerRecords(context));
            const categoryBundle = yield* logAndNull(buildCategoryRecords(context));
            const summary = yield* logAndNull(buildSummaryRecords(context));
            const entries: readonly (readonly [SiriCatalogKindEnum, readonly AppIntentEntity[]])[] = [
                ...(isDefined(walletAccounts) ? ([[SiriCatalogKindEnum.WALLET_ACCOUNT, walletAccounts]] as const) : []),
                ...(isDefined(accountAnswers) ? ([[SiriCatalogKindEnum.ACCOUNT_ANSWER, accountAnswers]] as const) : []),
                ...(isDefined(categoryBundle)
                    ? ([
                          [SiriCatalogKindEnum.CATEGORY, categoryBundle.categories],
                          [SiriCatalogKindEnum.CATEGORY_ANSWER, categoryBundle.categoryAnswers]
                      ] as const)
                    : []),
                ...(isDefined(summary) ? ([[SiriCatalogKindEnum.SUMMARY, summary]] as const) : [])
            ];
            const isComplete = isDefined(walletAccounts) && isDefined(accountAnswers) && isDefined(categoryBundle) && isDefined(summary);
            const catalogKey = yield* encodeJson(entries);

            if (isComplete && catalogKey === (yield* Ref.get(lastPublishedCatalogKey))) {
                return;
            }

            const publishResults = yield* Effect.forEach(entries, ([kind, records]) => publishCatalogSafe(kind, records));

            yield* Ref.set(lastPublishedCatalogKey, isComplete && publishResults.every(Boolean) ? catalogKey : null);
        });

        return {
            start: Effect.fn('SiriCatalogService.start')(() => ensureStarted()),
            publish: Effect.fn('SiriCatalogService.publish')(function* () {
                if (Platform.OS !== 'ios') {
                    return;
                }

                yield* ensureStarted();

                yield* publishSemaphore.withPermits(1)(
                    Effect.gen(function* () {
                        const currentVersion = yield* Ref.get(dirtyVersion);
                        const lastVersion = yield* Ref.get(publishedVersion);
                        const lastPublished = yield* Ref.get(lastPublishedAt);
                        const lastDateKey = yield* Ref.get(lastPublishedDateKey);
                        const now = yield* DateTime.nowAsDate;
                        const isDateChanged = lastDateKey !== format(now, 'yyyy-MM-dd');
                        const isWithinCooldown = isDefined(lastPublished) && now.getTime() - lastPublished < minPublishCooldownMs;

                        if (!isDateChanged && (currentVersion === lastVersion || isWithinCooldown)) {
                            return;
                        }

                        yield* publishCatalogs();
                        yield* markPublished(currentVersion, now);
                    })
                );
            }),
            refreshWalletAccounts: Effect.fn('SiriCatalogService.refreshWalletAccounts')(function* () {
                yield* publishSemaphore.withPermits(1)(publishWalletAccounts());
            }),
            mask: Effect.fn('SiriCatalogService.mask')(function* () {
                yield* Ref.set(isLockForced, true);
                yield* Ref.set(lastPublishedCatalogKey, null);
                yield* Ref.update(dirtyVersion, version => version + 1);
                yield* publishSemaphore.withPermits(1)(
                    Effect.forEach(
                        answerKinds,
                        kind => logAndContinue(sanitizeCatalog(kind).pipe(Effect.catch(() => publishCatalog(kind, [])))),
                        { discard: true }
                    )
                );
            }),
            unlock: Effect.fn('SiriCatalogService.unlock')(function* () {
                yield* ensureStarted();

                yield* publishSemaphore.withPermits(1)(
                    Effect.gen(function* () {
                        const currentVersion = yield* Ref.get(dirtyVersion);

                        yield* Ref.set(isLockForced, false);
                        yield* publishCatalogs();

                        if (Platform.OS === 'ios') {
                            const now = yield* DateTime.nowAsDate;

                            yield* markPublished(currentVersion, now);
                        }
                    })
                );
            }),
            clear: Effect.fn('SiriCatalogService.clear')(function* () {
                yield* publishSemaphore.withPermits(1)(
                    Effect.all(
                        Object.values(SiriCatalogKindEnum).map(kind => publishCatalog(kind, [])),
                        { mode: 'result' }
                    ).pipe(
                        Effect.flatMap(results => Effect.forEach(results, Effect.fromResult, { discard: true })),
                        Effect.andThen(Ref.update(dirtyVersion, version => version + 1)),
                        Effect.andThen(Ref.set(lastPublishedAt, null)),
                        Effect.andThen(Ref.set(lastPublishedDateKey, null)),
                        Effect.andThen(Ref.set(lastPublishedCatalogKey, null))
                    )
                );
            })
        };
    })
}) {
    static readonly layer = Layer.effect(SiriCatalogService, SiriCatalogService.make).pipe(
        Layer.provide([
            SettingsRepository.layer,
            AccountRepository.layer,
            CategoryRepository.layer,
            SpendingQueryService.layer,
            BalanceQueryService.layer,
            BudgetStatusQueryService.layer,
            RecurringQueryService.layer,
            DatabaseChangeService.layer
        ])
    );
}
