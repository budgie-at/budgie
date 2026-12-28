import {
    BudgetSinkingFundEntityTable,
    Db,
    RecurringSeriesEntityTable,
    RecurringSeriesTransactionEntityTable,
    TransactionEntityTable
} from '@budgie/contracts';
import { startOfDay } from 'date-fns/startOfDay';
import { subMonths } from 'date-fns/subMonths';
import { and, getTableColumns, gte, or, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined } from '@rnw-community/shared';

import { RecurringDetectorVersion } from '../constant/recurring-detector-version.constant';
import { RECURRING_STORED_HISTORY_MONTHS } from '../constant/recurring-stored-history-months.constant';
import { RECURRING_TRACKED_KINDS } from '../constant/recurring-tracked-kinds.constant';

import { chargeKindConditions, currentChargeCondition, liveLinkedTransactionCondition, selectCharges } from './recurring-charge-query';

import type { SQL, SQLWrapper } from 'drizzle-orm';

export class RecurringDetectionCheckRepository extends Context.Service<RecurringDetectionCheckRepository>()(
    '@budgie/recurring/RecurringDetectionCheckRepository',
    {
        make: Effect.sync(() => {
            const chunkLength = 1024;
            const modulus = 170_141_183_460_469_231_731_687_303_715_884_105_727n;
            const multiplier = 75_262_926_544_240_574_247_411_995_393_938_755_917n;
            const maxUserVersion = 2_147_483_647n;

            const digestHex = (content: string): number => {
                let digest = 1n;
                for (let start = 0; start < content.length; start += chunkLength) {
                    digest = (digest * multiplier + BigInt(`0x1${content.slice(start, start + chunkLength)}`)) % modulus;
                }

                return Number(digest % maxUserVersion) + 1;
            };

            const buildRowsJson = (fields: readonly SQLWrapper[], source: SQL) =>
                sql`(SELECT json_group_array(json_array(${sql.join([...fields], sql`, `)})) FROM ${source})`;

            const readDigest = Effect.fnUntraced(function* (now: Date, since: Date, defaultInstrumentId: number | null) {
                const detectorVersion = yield* RecurringDetectorVersion;
                const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
                const storedSince = subMonths(now, RECURRING_STORED_HISTORY_MONTHS);
                const isOldestDayStored = startOfDay(storedSince) >= storedSince;
                const context = `${detectorVersion}|${timeZone}|${startOfDay(now).getTime()}|${isOldestDayStored}|${defaultInstrumentId ?? 'null'}`;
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
                    const inputs = [
                        sql`${context}`,
                        buildRowsJson(Object.values(charges._.selectedFields), sql`${charges}`),
                        buildRowsJson(Object.values(getTableColumns(RecurringSeriesEntityTable)), sql`${RecurringSeriesEntityTable}`),
                        buildRowsJson(
                            Object.values(getTableColumns(RecurringSeriesTransactionEntityTable)),
                            sql`${RecurringSeriesTransactionEntityTable}`
                        ),
                        buildRowsJson([BudgetSinkingFundEntityTable.recurringSeriesId], sql`${BudgetSinkingFundEntityTable}`)
                    ];

                    return db.get<{ readonly content: string }>(sql`SELECT hex(${sql.join(inputs, sql` || `)}) AS content`);
                });

                return digestHex(content);
            });

            const readVerifiedDigest = Db.query(db =>
                db.get<{ readonly digest: number }>(sql`SELECT user_version AS digest FROM pragma_user_version`)
            );
            const countWrites = Db.query(db => db.get<{ readonly count: number }>(sql`SELECT total_changes() AS count`));

            const saveUnlessWritten = Effect.fnUntraced(function* (digest: number, writeCount: number) {
                if ((yield* countWrites).count === writeCount) {
                    yield* Db.query(db => db.run(sql.raw(`PRAGMA user_version = ${digest}`)));
                }
            });

            const logFailure = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
                effect.pipe(Effect.catch(error => Effect.as(Effect.logError(error), null)));

            return {
                runIfChanged: Effect.fn('RecurringDetectionCheckRepository.runIfChanged')(function* <A, E, R>(
                    now: Date,
                    since: Date,
                    defaultInstrumentId: number | null,
                    detection: Effect.Effect<A, E, R>
                ) {
                    const check = yield* logFailure(
                        Effect.all({
                            digest: readDigest(now, since, defaultInstrumentId),
                            verified: readVerifiedDigest,
                            writes: countWrites
                        })
                    );
                    if (isDefined(check) && check.digest === check.verified.digest) {
                        return;
                    }

                    yield* detection;
                    if (isDefined(check)) {
                        yield* logFailure(saveUnlessWritten(check.digest, check.writes.count));
                    }
                })
            };
        })
    }
) {
    static readonly layer = Layer.effect(RecurringDetectionCheckRepository, RecurringDetectionCheckRepository.make);
}
