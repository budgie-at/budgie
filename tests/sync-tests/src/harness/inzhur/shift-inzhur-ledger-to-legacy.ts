import { TransactionEntityTable, TransactionEntryEntityTable } from '@budgie/contracts';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { getKyivUtcOffsetMilliseconds } from '../../../../../packages/sync/src/core/utils/get-kyiv-utc-offset-milliseconds.util';
import { testDb } from '../scenario/test-db';

import { fetchInzhurOperationsLedger } from './fetch-inzhur-operations-ledger';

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
