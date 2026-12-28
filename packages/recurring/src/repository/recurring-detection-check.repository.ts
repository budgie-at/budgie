import {
    BudgetSinkingFundEntityTable,
    Db,
    hashText,
    RecurringSeriesEntityTable,
    RecurringSeriesTransactionEntityTable,
    TransactionEntityTable,
    YIELD_TO_UI
} from '@budgie/contracts';
import { startOfDay } from 'date-fns/startOfDay';
import { subMonths } from 'date-fns/subMonths';
import { and, Column, getColumns, gte, is, or, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { isDefined } from '@rnw-community/shared';

import { RecurringDetectionCheckStore } from '../constant/recurring-detection-check-store.constant';
import { RecurringDetectorVersion } from '../constant/recurring-detector-version.constant';
import { RECURRING_STORED_HISTORY_MONTHS } from '../constant/recurring-stored-history-months.constant';
import { RECURRING_TRACKED_KINDS } from '../constant/recurring-tracked-kinds.constant';

import { chargeKindConditions, currentChargeCondition, liveLinkedTransactionCondition, selectCharges } from './recurring-charge-query';

import type { SQLWrapper, Table } from 'drizzle-orm';

export class RecurringDetectionCheckRepository extends Context.Service<RecurringDetectionCheckRepository>()(
    '@budgie/recurring/RecurringDetectionCheckRepository',
    {
        make: Effect.sync(() => {
            const maxContentBytes = 4_194_304;
            const yieldThresholdChars = 131_072;
            const maxEscapedBytes = 6;
            const storeTimeout = '2 seconds';

            const buildRows = (columns: Record<string, SQLWrapper>, source: SQLWrapper | Table) => {
                const row = sql`json_array(${sql.join(Object.values(columns), sql`, `)})`;
                const rawBytes = sql.join(
                    Object.values(columns)
                        .filter(column => is(column, Column))
                        .map(column => sql`COALESCE(octet_length(${column}), 0)`),
                    sql` + `
                );
                const rowBytes = sql`CASE WHEN (${rawBytes}) * ${maxEscapedBytes} > ${maxContentBytes} THEN ${maxContentBytes + 1} ELSE octet_length(${row}) END`;

                return {
                    bytes: sql`(SELECT TOTAL(${rowBytes}) FROM ${source})`,
                    content: sql`(SELECT json_group_array(${row}) FROM ${source})`
                };
            };

            const readCalendarKey = (now: Date) =>
                Effect.sync(() => {
                    const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
                    const storedSince = subMonths(now, RECURRING_STORED_HISTORY_MONTHS);
                    const oldestDay = startOfDay(storedSince);

                    return `${timeZone}|${startOfDay(now).getTime()}|${oldestDay.getTime()}|${oldestDay >= storedSince}`;
                });

            const readInputs = Effect.fnUntraced(function* (now: Date, since: Date, defaultInstrumentId: number | null) {
                const detectorVersion = yield* RecurringDetectorVersion;
                const calendarKey = yield* readCalendarKey(now);
                const recentCondition = gte(TransactionEntityTable.operatedAt, since);

                const { content, writes } = yield* Db.query(db => {
                    const charges = selectCharges(
                        db,
                        defaultInstrumentId,
                        sql<string>`json_array(${TransactionEntityTable.type}, ${currentChargeCondition}, ${recentCondition})`,
                        and(
                            or(...RECURRING_TRACKED_KINDS.map(kind => and(...chargeKindConditions[kind]))),
                            sql`unlikely(${or(recentCondition, liveLinkedTransactionCondition)})`
                        )
                    ).as('charges');
                    const rows = [
                        buildRows(getColumns(charges), charges),
                        buildRows(getColumns(RecurringSeriesEntityTable), RecurringSeriesEntityTable),
                        buildRows(getColumns(RecurringSeriesTransactionEntityTable), RecurringSeriesTransactionEntityTable),
                        buildRows({ seriesId: BudgetSinkingFundEntityTable.recurringSeriesId }, BudgetSinkingFundEntityTable)
                    ];
                    const bytes = sql.join(
                        rows.map(row => row.bytes),
                        sql` + `
                    );
                    const allContent = sql.join(
                        rows.map(row => row.content),
                        sql` || `
                    );

                    return db.$primary.get<{ readonly content: string | null; readonly writes: number }>(
                        sql`SELECT total_changes() AS writes, CASE WHEN ${bytes} <= ${maxContentBytes} THEN ${allContent} END AS content`
                    );
                });

                return isDefined(content) && calendarKey === (yield* readCalendarKey(now))
                    ? {
                          writes,
                          calendarKey,
                          inputs: `${detectorVersion}|${calendarKey}|${defaultInstrumentId ?? 'null'}|${content}`
                      }
                    : null;
            });

            const nullOnFailure = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
                Effect.catchCause(effect, cause => Effect.as(Effect.logError(cause), null));

            const countWrites = Db.query(db => db.get<{ readonly count: number }>(sql`SELECT total_changes() AS count`)).pipe(
                Effect.map(({ count }) => count)
            );
            const buildCheck = (inputs: string): string => `${inputs.length}:${hashText(inputs)}`;

            return {
                runIfChanged: Effect.fn('RecurringDetectionCheckRepository.runIfChanged')(function* <A, E, R>(
                    now: Date,
                    since: Date,
                    defaultInstrumentId: number | null,
                    detection: Effect.Effect<A, E, R>
                ) {
                    const db = yield* Db;
                    const callerTransaction = yield* Effect.serviceOption(db.$client.transactionService);
                    if (Option.isSome(callerTransaction)) {
                        yield* detection;

                        return;
                    }

                    const store = yield* RecurringDetectionCheckStore;
                    const savedCheck = yield* nullOnFailure(store.read.pipe(Effect.timeout(storeTimeout)));
                    const before = yield* nullOnFailure(readInputs(now, since, defaultInstrumentId));
                    if (!isDefined(before)) {
                        yield* Db.transaction(detection);

                        return;
                    }
                    const computedCheck =
                        isDefined(savedCheck) && savedCheck.startsWith(`${before.inputs.length}:`) ? buildCheck(before.inputs) : null;
                    if (isDefined(computedCheck) && computedCheck === savedCheck) {
                        return;
                    }

                    const pause = before.inputs.length >= yieldThresholdChars ? YIELD_TO_UI : Effect.void;
                    yield* pause;
                    const { writesAfter, sameCalendar } = yield* Db.transaction(
                        Effect.gen(function* () {
                            const atStart = yield* nullOnFailure(readCalendarKey(now));
                            yield* detection;
                            const atEnd = yield* nullOnFailure(readCalendarKey(now));

                            return {
                                writesAfter: yield* countWrites,
                                sameCalendar: atStart === before.calendarKey && atEnd === before.calendarKey
                            };
                        })
                    );
                    if (writesAfter !== before.writes) {
                        return;
                    }
                    yield* pause;
                    if (sameCalendar) {
                        yield* nullOnFailure(
                            Effect.suspend(() => store.save(computedCheck ?? buildCheck(before.inputs))).pipe(Effect.timeout(storeTimeout))
                        );
                    }
                })
            };
        })
    }
) {
    static readonly layer = Layer.effect(RecurringDetectionCheckRepository, RecurringDetectionCheckRepository.make);
}
