import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Order from 'effect/Order';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { Db } from '../../@generic/service/db.service';
import { TransactionRejectedPairEntityTable } from '../table/transaction-rejected-pair-entity.table';

export class TransactionRejectedPairRepository extends Context.Service<TransactionRejectedPairRepository>()(
    '@budgie/contracts/TransactionRejectedPairRepository',
    {
        make: Effect.succeed({
            rejectConsolidationChildren: Effect.fn('TransactionRejectedPairRepository.rejectConsolidationChildren')(function* (
                canonicalTransactionId: number,
                isCanonicalRetained: boolean
            ) {
                const children = (yield* Db.query(db =>
                    db.query.TransactionEntityTable.findMany({
                        columns: { id: true, syncId: true },
                        where: {
                            deletedAt: { isNull: true },
                            OR: [
                                { consolidationParentTransactionId: canonicalTransactionId },
                                ...(isCanonicalRetained ? [{ id: canonicalTransactionId }] : [])
                            ]
                        }
                    })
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

            findConsolidationChildSyncIds: Effect.fn('TransactionRejectedPairRepository.findConsolidationChildSyncIds')(function* (
                canonicalTransactionId: number
            ) {
                const children = yield* Db.query(db =>
                    db.query.TransactionEntityTable.findMany({
                        columns: { syncId: true },
                        where: { consolidationParentTransactionId: canonicalTransactionId }
                    })
                );

                return children.map(({ syncId }) => syncId).filter(isDefined);
            }),

            hasRejectedPair: Effect.fn('TransactionRejectedPairRepository.hasRejectedPair')(function* (syncIds: readonly string[]) {
                if (syncIds.length < 2) {
                    return false;
                }

                const row = yield* Db.query(db =>
                    db.query.TransactionRejectedPairEntityTable.findFirst({
                        columns: { firstSyncId: true },
                        where: { firstSyncId: { in: [...syncIds] }, secondSyncId: { in: [...syncIds] } }
                    })
                );

                return isDefined(row);
            })
        })
    }
) {
    static readonly layer = Layer.effect(TransactionRejectedPairRepository, TransactionRejectedPairRepository.make);
}
