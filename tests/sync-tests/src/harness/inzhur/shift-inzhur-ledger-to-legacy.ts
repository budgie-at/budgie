import { SyncEntityTable, TransactionEntityTable, TransactionEntryEntityTable } from '@budgie/contracts';
import { eq, like } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { getKyivUtcOffsetMilliseconds } from '../../../../../packages/sync/src/core/utils/get-kyiv-utc-offset-milliseconds.util';
import { testDb } from '../scenario/test-db';

import { fetchInzhurOperationsLedger } from './fetch-inzhur-operations-ledger';
import { requireInzhurSetup } from './require-inzhur-setup';

const MILLISECONDS_PER_SECOND = 1000;

const toShiftedLegacyId = (externalId: string) => {
    const [seconds = '', ...rest] = externalId.replace(/^inzhur:op2?:/u, '').split(':');
    const shiftedSeconds =
        Number(seconds) + getKyivUtcOffsetMilliseconds(Number(seconds) * MILLISECONDS_PER_SECOND) / MILLISECONDS_PER_SECOND;

    return `inzhur:op:${[shiftedSeconds, ...rest].join(':')}`;
};

export const shiftInzhurLedgerToLegacy = Effect.gen(function* () {
    const ledger = (yield* fetchInzhurOperationsLedger).toSorted((left, right) => right.operatedAt.getTime() - left.operatedAt.getTime());

    for (const transaction of ledger) {
        const legacyId = toShiftedLegacyId(transaction.externalId ?? '');
        const shiftMilliseconds = Number(legacyId.split(':')[2]) * MILLISECONDS_PER_SECOND - transaction.operatedAt.getTime();

        yield* testDb
            .update(TransactionEntityTable)
            .set({ externalId: legacyId, operatedAt: new Date(transaction.operatedAt.getTime() + shiftMilliseconds) })
            .where(eq(TransactionEntityTable.id, transaction.id));
        yield* testDb
            .update(TransactionEntryEntityTable)
            .set({ externalId: legacyId })
            .where(eq(TransactionEntryEntityTable.transactionId, transaction.id));
    }
}).pipe(Effect.asVoid);

export const shiftInzhurCoverageToLegacy = Effect.gen(function* () {
    const { cashSync } = yield* requireInzhurSetup();
    const shiftOf = (at: Date) => getKyivUtcOffsetMilliseconds(at.getTime());

    if (isDefined(cashSync.backwardSyncedAt) && isDefined(cashSync.forwardSyncedAt)) {
        yield* testDb
            .update(SyncEntityTable)
            .set({
                backwardSyncedAt: new Date(cashSync.backwardSyncedAt.getTime() + shiftOf(cashSync.backwardSyncedAt)),
                forwardSyncedAt: new Date(cashSync.forwardSyncedAt.getTime() + shiftOf(cashSync.forwardSyncedAt))
            })
            .where(eq(SyncEntityTable.id, cashSync.id));
    }

    const [adjustment] = yield* testDb
        .select()
        .from(TransactionEntityTable)
        .where(eq(TransactionEntityTable.externalId, 'inzhur:before-export'));

    if (isDefined(adjustment)) {
        yield* testDb
            .update(TransactionEntityTable)
            .set({ operatedAt: new Date(adjustment.operatedAt.getTime() + shiftOf(adjustment.operatedAt)) })
            .where(eq(TransactionEntityTable.id, adjustment.id));
    }
}).pipe(Effect.asVoid);

export const shiftInzhurEntriesToLegacy = Effect.gen(function* () {
    const entries = yield* testDb
        .select()
        .from(TransactionEntryEntityTable)
        .where(like(TransactionEntryEntityTable.externalId, 'inzhur:op2:%'));

    for (const entry of entries) {
        yield* testDb
            .update(TransactionEntryEntityTable)
            .set({ externalId: toShiftedLegacyId(entry.externalId ?? '') })
            .where(eq(TransactionEntryEntityTable.id, entry.id));
    }
}).pipe(Effect.asVoid);
