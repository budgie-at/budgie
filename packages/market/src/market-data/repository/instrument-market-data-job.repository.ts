import { Db, InstrumentMarketDataJobEntityTable, InstrumentMarketDataJobStatusEnum } from '@budgie/contracts';
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, ne, notExists, or, sql } from 'drizzle-orm';
import { QueryBuilder, alias } from 'drizzle-orm/sqlite-core';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { MARKET_DATA_JOB_MAX_ATTEMPTS, MARKET_DATA_JOB_STALE_LOCK_MS } from '../constant/market-data-job-retry.constant';

import type { InstrumentMarketDataJobCreateEntityInterface, InstrumentMarketDataJobEntityInterface } from '@budgie/contracts';

export class InstrumentMarketDataJobRepository extends Context.Service<InstrumentMarketDataJobRepository>()(
    '@budgie/market/InstrumentMarketDataJobRepository',
    {
        make: Effect.sync(() => {
            const recoveringRefetch = alias(InstrumentMarketDataJobEntityTable, 'recovering_refetch');
            const isUnrecoveredFailure = notExists(
                new QueryBuilder()
                    .select({ id: recoveringRefetch.id })
                    .from(recoveringRefetch)
                    .where(
                        and(
                            eq(recoveringRefetch.instrumentId, InstrumentMarketDataJobEntityTable.instrumentId),
                            eq(recoveringRefetch.quoteInstrumentId, InstrumentMarketDataJobEntityTable.quoteInstrumentId),
                            eq(recoveringRefetch.isRefetch, true),
                            eq(recoveringRefetch.status, InstrumentMarketDataJobStatusEnum.COMPLETED),
                            lte(recoveringRefetch.fromDate, InstrumentMarketDataJobEntityTable.fromDate),
                            gte(recoveringRefetch.toDate, InstrumentMarketDataJobEntityTable.toDate),
                            gte(recoveringRefetch.completedAt, InstrumentMarketDataJobEntityTable.updatedAt),
                            isNull(recoveringRefetch.deletedAt)
                        )
                    )
            );
            const buildInstrumentQuoteFilter = (instrumentId: number, quoteInstrumentId: number) =>
                ({
                    instrumentId,
                    quoteInstrumentId,
                    deletedAt: { isNull: true }
                }) as const;

            const buildClaimableCondition = (maxAttempts: number, staleLockedBefore: Date) =>
                and(
                    or(
                        inArray(InstrumentMarketDataJobEntityTable.status, [
                            InstrumentMarketDataJobStatusEnum.PENDING,
                            InstrumentMarketDataJobStatusEnum.FAILED
                        ]),
                        and(
                            eq(InstrumentMarketDataJobEntityTable.status, InstrumentMarketDataJobStatusEnum.RUNNING),
                            isNotNull(InstrumentMarketDataJobEntityTable.lockedAt),
                            lte(InstrumentMarketDataJobEntityTable.lockedAt, staleLockedBefore)
                        )
                    ),
                    sql`${InstrumentMarketDataJobEntityTable.attempts} < ${maxAttempts}`,
                    isNull(InstrumentMarketDataJobEntityTable.deletedAt)
                );

            const buildOpenCondition = (maxAttempts: number, staleLockedBefore: Date) =>
                and(
                    isNull(InstrumentMarketDataJobEntityTable.deletedAt),
                    or(
                        buildClaimableCondition(maxAttempts, staleLockedBefore),
                        and(
                            eq(InstrumentMarketDataJobEntityTable.status, InstrumentMarketDataJobStatusEnum.RUNNING),
                            gt(InstrumentMarketDataJobEntityTable.lockedAt, staleLockedBefore)
                        )
                    )
                );

            const buildClaimOwnerCondition = (job: Pick<InstrumentMarketDataJobEntityInterface, 'id' | 'attempts' | 'lockedAt'>) =>
                and(
                    eq(InstrumentMarketDataJobEntityTable.id, job.id),
                    eq(InstrumentMarketDataJobEntityTable.status, InstrumentMarketDataJobStatusEnum.RUNNING),
                    eq(InstrumentMarketDataJobEntityTable.attempts, job.attempts),
                    isDefined(job.lockedAt)
                        ? eq(InstrumentMarketDataJobEntityTable.lockedAt, job.lockedAt)
                        : isNull(InstrumentMarketDataJobEntityTable.lockedAt)
                );

            const markFinished = (
                job: Pick<InstrumentMarketDataJobEntityInterface, 'id' | 'attempts' | 'lockedAt'>,
                status: InstrumentMarketDataJobStatusEnum.COMPLETED | InstrumentMarketDataJobStatusEnum.UNSUPPORTED
            ) =>
                Db.query(db =>
                    db
                        .update(InstrumentMarketDataJobEntityTable)
                        .set({ status, lockedAt: null, completedAt: new Date(), updatedAt: new Date() })
                        .where(buildClaimOwnerCondition(job))
                        .returning({ id: InstrumentMarketDataJobEntityTable.id })
                ).pipe(Effect.map(isNotEmptyArray));

            const makeCompletedCoveringCheck =
                (isRefetchOnly: boolean) => (instrumentId: number, quoteInstrumentId: number, fromDate: string, toDate: string) =>
                    Db.query(db =>
                        db
                            .select({ id: InstrumentMarketDataJobEntityTable.id })
                            .from(InstrumentMarketDataJobEntityTable)
                            .where(
                                and(
                                    eq(InstrumentMarketDataJobEntityTable.instrumentId, instrumentId),
                                    eq(InstrumentMarketDataJobEntityTable.quoteInstrumentId, quoteInstrumentId),
                                    eq(InstrumentMarketDataJobEntityTable.status, InstrumentMarketDataJobStatusEnum.COMPLETED),
                                    lte(InstrumentMarketDataJobEntityTable.fromDate, fromDate),
                                    gte(InstrumentMarketDataJobEntityTable.toDate, toDate),
                                    isNull(InstrumentMarketDataJobEntityTable.deletedAt),
                                    ...(isRefetchOnly ? [eq(InstrumentMarketDataJobEntityTable.isRefetch, true)] : [])
                                )
                            )
                            .limit(1)
                    ).pipe(Effect.map(isNotEmptyArray));

            const uniqueJobTarget = [
                InstrumentMarketDataJobEntityTable.instrumentId,
                InstrumentMarketDataJobEntityTable.quoteInstrumentId,
                InstrumentMarketDataJobEntityTable.fromDate,
                InstrumentMarketDataJobEntityTable.toDate
            ];

            return {
                enqueueRefetches: (inputs: InstrumentMarketDataJobCreateEntityInterface[]) =>
                    isNotEmptyArray(inputs)
                        ? Db.query(db =>
                              db
                                  .insert(InstrumentMarketDataJobEntityTable)
                                  .values(inputs.map(input => ({ ...input, isRefetch: true })))
                                  .onConflictDoUpdate({
                                      target: uniqueJobTarget,
                                      set: {
                                          status: InstrumentMarketDataJobStatusEnum.PENDING,
                                          attempts: 0,
                                          lockedAt: null,
                                          completedAt: null,
                                          lastError: null,
                                          isRefetch: true,
                                          updatedAt: new Date()
                                      },
                                      setWhere: and(
                                          ne(InstrumentMarketDataJobEntityTable.status, InstrumentMarketDataJobStatusEnum.RUNNING),
                                          or(
                                              ne(InstrumentMarketDataJobEntityTable.status, InstrumentMarketDataJobStatusEnum.FAILED),
                                              lt(InstrumentMarketDataJobEntityTable.attempts, MARKET_DATA_JOB_MAX_ATTEMPTS)
                                          )
                                      )
                                  })
                          ).pipe(Effect.asVoid)
                        : Effect.void,
                hasCompletedCovering: makeCompletedCoveringCheck(false),
                hasCompletedRefetchCovering: makeCompletedCoveringCheck(true),
                enqueueMany: Effect.fn('InstrumentMarketDataJobRepository.enqueueMany')(function* (
                    inputs: InstrumentMarketDataJobCreateEntityInterface[]
                ) {
                    if (!isNotEmptyArray(inputs)) {
                        return;
                    }

                    yield* Db.query(db =>
                        db.insert(InstrumentMarketDataJobEntityTable).values(inputs).onConflictDoNothing({ target: uniqueJobTarget })
                    );
                }),
                claimNext: Effect.fn('InstrumentMarketDataJobRepository.claimNext')(function* (
                    maxAttempts: number,
                    staleLockedBefore: Date
                ) {
                    const now = yield* DateTime.nowAsDate;
                    const jobs = yield* Db.query(db => {
                        const nextJobQuery = db
                            .select({ id: InstrumentMarketDataJobEntityTable.id })
                            .from(InstrumentMarketDataJobEntityTable)
                            .where(buildClaimableCondition(maxAttempts, staleLockedBefore))
                            .orderBy(desc(InstrumentMarketDataJobEntityTable.priority), asc(InstrumentMarketDataJobEntityTable.updatedAt))
                            .limit(1);

                        return db
                            .update(InstrumentMarketDataJobEntityTable)
                            .set({
                                status: InstrumentMarketDataJobStatusEnum.RUNNING,
                                attempts: sql`${InstrumentMarketDataJobEntityTable.attempts} + 1`,
                                lockedAt: now,
                                lastError: null,
                                updatedAt: now
                            })
                            .where(inArray(InstrumentMarketDataJobEntityTable.id, nextJobQuery))
                            .returning();
                    });

                    return jobs.at(0);
                }),
                isClaimOwner: (job: Pick<InstrumentMarketDataJobEntityInterface, 'id' | 'attempts' | 'lockedAt'>) =>
                    Db.query(db =>
                        db
                            .select({ id: InstrumentMarketDataJobEntityTable.id })
                            .from(InstrumentMarketDataJobEntityTable)
                            .where(buildClaimOwnerCondition(job))
                    ).pipe(Effect.map(isNotEmptyArray)),
                hasOpen: (instrumentId: number, quoteInstrumentId: number, maxAttempts: number, staleLockedBefore: Date) =>
                    Db.query(db =>
                        db
                            .select({ id: InstrumentMarketDataJobEntityTable.id })
                            .from(InstrumentMarketDataJobEntityTable)
                            .where(
                                and(
                                    eq(InstrumentMarketDataJobEntityTable.instrumentId, instrumentId),
                                    eq(InstrumentMarketDataJobEntityTable.quoteInstrumentId, quoteInstrumentId),
                                    buildOpenCondition(maxAttempts, staleLockedBefore)
                                )
                            )
                            .limit(1)
                    ).pipe(Effect.map(isNotEmptyArray)),
                hasActiveForInstruments: (instrumentIds: readonly number[]) =>
                    isNotEmptyArray(instrumentIds)
                        ? Effect.flatMap(DateTime.now, now =>
                              Db.query(db =>
                                  db
                                      .select({ id: InstrumentMarketDataJobEntityTable.id })
                                      .from(InstrumentMarketDataJobEntityTable)
                                      .where(
                                          and(
                                              inArray(InstrumentMarketDataJobEntityTable.instrumentId, [...instrumentIds]),
                                              buildOpenCondition(
                                                  MARKET_DATA_JOB_MAX_ATTEMPTS,
                                                  DateTime.toDateUtc(DateTime.subtractDuration(now, MARKET_DATA_JOB_STALE_LOCK_MS))
                                              )
                                          )
                                      )
                                      .limit(1)
                              ).pipe(Effect.map(isNotEmptyArray))
                          )
                        : Effect.succeed(false),
                markCompleted: (job: Pick<InstrumentMarketDataJobEntityInterface, 'id' | 'attempts' | 'lockedAt'>) =>
                    markFinished(job, InstrumentMarketDataJobStatusEnum.COMPLETED),
                markUnsupported: (job: Pick<InstrumentMarketDataJobEntityInterface, 'id' | 'attempts' | 'lockedAt'>) =>
                    markFinished(job, InstrumentMarketDataJobStatusEnum.UNSUPPORTED),
                markFailed: (job: Pick<InstrumentMarketDataJobEntityInterface, 'id' | 'attempts' | 'lockedAt'>, errorMessage: string) =>
                    Db.query(db =>
                        db
                            .update(InstrumentMarketDataJobEntityTable)
                            .set({
                                status: InstrumentMarketDataJobStatusEnum.FAILED,
                                lockedAt: null,
                                lastError: errorMessage,
                                updatedAt: new Date()
                            })
                            .where(buildClaimOwnerCondition(job))
                    ).pipe(Effect.asVoid),
                findUnsupportedInstrumentIds: (quoteInstrumentId: number) =>
                    Db.query(db =>
                        db
                            .selectDistinct({ instrumentId: InstrumentMarketDataJobEntityTable.instrumentId })
                            .from(InstrumentMarketDataJobEntityTable)
                            .where(
                                and(
                                    eq(InstrumentMarketDataJobEntityTable.quoteInstrumentId, quoteInstrumentId),
                                    eq(InstrumentMarketDataJobEntityTable.status, InstrumentMarketDataJobStatusEnum.UNSUPPORTED),
                                    isNull(InstrumentMarketDataJobEntityTable.deletedAt)
                                )
                            )
                    ).pipe(Effect.map(rows => rows.map(row => row.instrumentId))),
                findUncompletedRefetches: (instrumentIds: readonly number[]) =>
                    Db.query(db =>
                        db
                            .select({
                                instrumentId: InstrumentMarketDataJobEntityTable.instrumentId,
                                toDate: InstrumentMarketDataJobEntityTable.toDate
                            })
                            .from(InstrumentMarketDataJobEntityTable)
                            .where(
                                and(
                                    inArray(InstrumentMarketDataJobEntityTable.instrumentId, [...instrumentIds]),
                                    eq(InstrumentMarketDataJobEntityTable.isRefetch, true),
                                    or(
                                        inArray(InstrumentMarketDataJobEntityTable.status, [
                                            InstrumentMarketDataJobStatusEnum.PENDING,
                                            InstrumentMarketDataJobStatusEnum.RUNNING
                                        ]),
                                        and(
                                            eq(InstrumentMarketDataJobEntityTable.status, InstrumentMarketDataJobStatusEnum.FAILED),
                                            isUnrecoveredFailure
                                        )
                                    ),
                                    isNull(InstrumentMarketDataJobEntityTable.deletedAt)
                                )
                            )
                    ),
                findLatestByInstrumentAndQuote: (instrumentId: number, quoteInstrumentId: number) =>
                    Db.query(db =>
                        db.query.InstrumentMarketDataJobEntityTable.findFirst({
                            where: buildInstrumentQuoteFilter(instrumentId, quoteInstrumentId),
                            orderBy: { updatedAt: 'desc' }
                        })
                    )
            };
        })
    }
) {
    static readonly layer = Layer.effect(InstrumentMarketDataJobRepository, InstrumentMarketDataJobRepository.make);
}
