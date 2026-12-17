import { and, eq, inArray, isNull } from 'drizzle-orm';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Order from 'effect/Order';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { Db } from '../../@generic/service/db.service';
import { TransactionEntityTable } from '../../transaction/table/transaction-entity.table';
import { TransactionRejectedPairEntityTable } from '../table/transaction-rejected-pair-entity.table';

export class TransactionRejectedPairRepository extends Context.Service<TransactionRejectedPairRepository>()(
    '@budgie/contracts/TransactionRejectedPairRepository',
    {
        make: Effect.succeed({
            rejectConsolidationChildren: Effect.fn('TransactionRejectedPairRepository.rejectConsolidationChildren')(function* (
                canonicalTransactionId: number
            ) {
                const children = (yield* Db.query(db =>
                    db
                        .select({ id: TransactionEntityTable.id, syncId: TransactionEntityTable.syncId })
                        .from(TransactionEntityTable)
                        .where(
                            and(
                                eq(TransactionEntityTable.consolidationParentTransactionId, canonicalTransactionId),
                                isNull(TransactionEntityTable.deletedAt)
                            )
                        )
                )).flatMap(({ id, syncId }) => (isDefined(syncId) ? [{ id, syncId }] : []));
                const ordered = Arr.sortWith(children, child => child.syncId, Order.String);
                const rows = ordered.flatMap((first, index) =>
                    ordered.slice(index + 1).map(second => ({
                        transactionId: first.id,
                        firstSyncId: first.syncId,
                        secondSyncId: second.syncId
                    }))
                );

                if (!isNotEmptyArray(rows)) {
                    return;
                }

                yield* Db.query(db => db.insert(TransactionRejectedPairEntityTable).values(rows).onConflictDoNothing());
            }),

            hasRejectedPair: Effect.fn('TransactionRejectedPairRepository.hasRejectedPair')(function* (syncIds: readonly string[]) {
                if (syncIds.length < 2) {
                    return false;
                }

                const rows = yield* Db.query(db =>
                    db
                        .select({ firstSyncId: TransactionRejectedPairEntityTable.firstSyncId })
                        .from(TransactionRejectedPairEntityTable)
                        .where(
                            and(
                                inArray(TransactionRejectedPairEntityTable.firstSyncId, [...syncIds]),
                                inArray(TransactionRejectedPairEntityTable.secondSyncId, [...syncIds])
                            )
                        )
                        .limit(1)
                );

                return isNotEmptyArray(rows);
            })
        })
    }
) {
    static readonly layer = Layer.effect(TransactionRejectedPairRepository, TransactionRejectedPairRepository.make);
}
