import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Order from 'effect/Order';
import * as Schema from 'effect/Schema';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { Db } from '../../@generic/service/db.service';
import { RejectedGroupMemberSyncIdsSchema } from '../constant/rejected-group-member-sync-ids-schema.constant';
import { TransactionRejectedGroupEntityTable } from '../table/transaction-rejected-group-entity.table';
import { buildConsolidationMemberSyncIdsSql } from '../utils/build-consolidation-member-sync-ids-sql.util';
import { buildNotRejectedGroupSql } from '../utils/build-not-rejected-group-sql.util';

export class TransactionRejectedGroupRepository extends Context.Service<TransactionRejectedGroupRepository>()(
    '@budgie/contracts/TransactionRejectedGroupRepository',
    {
        make: Effect.succeed({
            rejectConsolidationGroup: Effect.fn('TransactionRejectedGroupRepository.rejectConsolidationGroup')(function* (
                canonicalTransactionId: number,
                isCanonicalRetained: boolean
            ) {
                const members = yield* Db.query(db =>
                    db.query.TransactionEntityTable.findMany({
                        columns: { id: true, syncId: true, syncZone: true },
                        where: {
                            deletedAt: { isNull: true },
                            OR: [
                                { consolidationParentTransactionId: canonicalTransactionId },
                                ...(isCanonicalRetained ? [{ id: canonicalTransactionId }] : [])
                            ]
                        }
                    })
                );
                const memberSyncIds = members.map(member => member.syncId).filter(isDefined);

                if (!isNotEmptyArray(memberSyncIds) || memberSyncIds.length !== members.length) {
                    return;
                }

                const groupKey = yield* Schema.encodeEffect(RejectedGroupMemberSyncIdsSchema)(Arr.sort(memberSyncIds, Order.String)).pipe(
                    Effect.orDie
                );

                yield* Db.query(db =>
                    db
                        .insert(TransactionRejectedGroupEntityTable)
                        .values(members.map(({ id, syncZone }) => ({ transactionId: id, syncZone, memberSyncIds: groupKey })))
                        .onConflictDoNothing()
                );
            }),

            hasRejectedGroup: Effect.fn('TransactionRejectedGroupRepository.hasRejectedGroup')(function* (
                transactionIds: readonly number[]
            ) {
                if (!isNotEmptyArray(transactionIds)) {
                    return false;
                }

                const rows = yield* Db.unsafeRead<{ readonly isAllowed: number }>(
                    `SELECT ${buildNotRejectedGroupSql(buildConsolidationMemberSyncIdsSql(transactionIds.map(() => '?')))} AS isAllowed`,
                    [...transactionIds, ...transactionIds]
                );

                return rows.some(({ isAllowed }) => isAllowed === 0);
            })
        })
    }
) {
    static readonly layer = Layer.effect(TransactionRejectedGroupRepository, TransactionRejectedGroupRepository.make);
}
