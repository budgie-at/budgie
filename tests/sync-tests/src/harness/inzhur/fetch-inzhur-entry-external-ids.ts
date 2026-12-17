import { ExternalSourceEnum, TransactionEntityTable, TransactionEntryEntityTable } from '@budgie/contracts';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { testDb } from '../scenario/test-db';

export const fetchInzhurEntryExternalIds = Effect.map(
    testDb
        .select({ externalId: TransactionEntryEntityTable.externalId })
        .from(TransactionEntryEntityTable)
        .innerJoin(TransactionEntityTable, eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id))
        .where(eq(TransactionEntityTable.externalSource, ExternalSourceEnum.INZHUR)),
    rows =>
        rows
            .map(({ externalId }) => externalId)
            .filter(isDefined)
            .sort()
);
