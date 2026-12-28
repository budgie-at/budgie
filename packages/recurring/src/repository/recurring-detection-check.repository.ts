import {
    BudgetSinkingFundEntityTable,
    Db,
    hashText,
    RecurringSeriesEntityTable,
    RecurringSeriesTransactionEntityTable,
    TransactionEntityTable
} from '@budgie/contracts';
import { startOfDay } from 'date-fns/startOfDay';
import { subMonths } from 'date-fns/subMonths';
import { and, getColumns, gte, or, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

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

            const buildRows = (columns: Record<string, SQLWrapper>, source: SQLWrapper | Table) => {
                const row = sql`json_array(${sql.join(Object.values(columns), sql`, `)})`;

                return {
                    bytes: sql`(SELECT TOTAL(octet_length(${row})) FROM ${source})`,
                    content: sql`(SELECT json_group_array(${row}) FROM ${source})`
                };
            };

            const readInputs = Effect.fnUntraced(function* (now: Date, since: Date, defaultInstrumentId: number | null) {
                const detectorVersion = yield* RecurringDetectorVersion;
                const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
                const storedSince = subMonths(now, RECURRING_STORED_HISTORY_MONTHS);
                const isOldestDayStored = startOfDay(storedSince) >= storedSince;
                const recentCondition = gte(TransactionEntityTable.operatedAt, since);

                const { content } = yield* Db.query(db => {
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

                    return db.get<{ readonly content: string | null }>(
                        sql`SELECT CASE WHEN ${bytes} <= ${maxContentBytes} THEN ${allContent} END AS content`
                    );
                });

                return isDefined(content)
                    ? `${detectorVersion}|${timeZone}|${startOfDay(now).getTime()}|${isOldestDayStored}|${defaultInstrumentId ?? 'null'}|${content}`
                    : null;
            });

            const nullOnFailure = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
                Effect.catchCause(effect, cause => Effect.as(Effect.logError(cause), null));

            const countWrites = Db.query(db => db.get<{ readonly count: number }>(sql`SELECT total_changes() AS count`)).pipe(
                Effect.map(({ count }) => count)
            );
            const buildCheck = (inputs: string): string => `${inputs.length}:${hashText(inputs)}`;
            const isVerified = (savedCheck: string, inputs: string): boolean =>
                savedCheck.startsWith(`${inputs.length}:`) && savedCheck === buildCheck(inputs);

            const detectIfChanged = Effect.fnUntraced(function* <A, E, R>(
                savedCheck: string | null,
                readCurrentInputs: ReturnType<typeof readInputs>,
                detection: Effect.Effect<A, E, R>
            ) {
                const before = yield* nullOnFailure(Effect.all({ inputs: readCurrentInputs, writes: countWrites }));
                if (isDefined(before?.inputs) && isDefined(savedCheck) && isVerified(savedCheck, before.inputs)) {
                    return null;
                }

                yield* detection;

                return isDefined(before) && before.writes === (yield* nullOnFailure(countWrites)) ? before.inputs : null;
            });

            return {
                runIfChanged: Effect.fn('RecurringDetectionCheckRepository.runIfChanged')(function* <A, E, R>(
                    now: Date,
                    since: Date,
                    defaultInstrumentId: number | null,
                    detection: Effect.Effect<A, E, R>
                ) {
                    const store = yield* RecurringDetectionCheckStore;
                    const savedCheck = yield* nullOnFailure(store.read);
                    const verifiedInputs = yield* Db.transaction(
                        detectIfChanged(savedCheck, readInputs(now, since, defaultInstrumentId), detection)
                    );
                    if (isDefined(verifiedInputs)) {
                        yield* nullOnFailure(Effect.suspend(() => store.save(buildCheck(verifiedInputs))));
                    }
                })
            };
        })
    }
) {
    static readonly layer = Layer.effect(RecurringDetectionCheckRepository, RecurringDetectionCheckRepository.make);
}
