import { ne } from 'drizzle-orm';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Order from 'effect/Order';
import * as Schema from 'effect/Schema';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { Db } from '../../@generic/service/db.service';
import { SyncIdentityRepository } from '../../cloud-sync/repository/sync-identity.repository';
import { TransactionConsolidationTypeEnum } from '../../transaction/enum/transaction-consolidation-type.enum';
import { TransactionTypeEnum } from '../../transaction/enum/transaction-type.enum';
import { isPreExistingCanonical } from '../../transaction/utils/is-pre-existing-canonical.util';
import { REJECTED_GROUP_MEMBER_CONVERTED_TO_TRANSFER_SQL } from '../constant/rejected-group-member-converted-to-transfer-sql.constant';
import { RejectedGroupMemberSyncIdsSchema } from '../constant/rejected-group-member-sync-ids-schema.constant';
import { TransactionRejectedGroupEntityTable } from '../table/transaction-rejected-group-entity.table';
import { buildBlockingRejectedGroupMemberSql } from '../utils/build-blocking-rejected-group-member-sql.util';
import { buildNotRejectedMembersSql } from '../utils/build-not-rejected-members-sql.util';

import type { TransactionEntityInterface } from '../../transaction/entity/transaction-entity.interface';

export class TransactionRejectedGroupRepository extends Context.Service<TransactionRejectedGroupRepository>()(
    '@budgie/contracts/TransactionRejectedGroupRepository',
    {
        make: Effect.gen(function* () {
            const syncIdentityRepository = yield* SyncIdentityRepository;

            const findChildren = (parentIds: readonly number[]) =>
                Db.query(db =>
                    db.query.TransactionEntityTable.findMany({
                        columns: {
                            id: true,
                            syncId: true,
                            syncZone: true,
                            type: true,
                            consolidationType: true,
                            externalId: true,
                            externalSource: true
                        },
                        where: { deletedAt: { isNull: true }, consolidationParentTransactionId: { in: [...parentIds] } },
                        orderBy: { id: 'asc' }
                    })
                );

            const findGroupMembers = Effect.fnUntraced(function* (canonicalTransactionId: number, isCanonicalRetained: boolean) {
                const retainedCanonical = isCanonicalRetained
                    ? yield* Db.query(db =>
                          db.query.TransactionEntityTable.findMany({
                              columns: { id: true, syncId: true, syncZone: true, type: true },
                              where: { id: canonicalTransactionId, deletedAt: { isNull: true } }
                          })
                      )
                    : [];
                const members: Pick<TransactionEntityInterface, 'id' | 'syncId' | 'syncZone' | 'type'>[] = [...retainedCanonical];
                let parentIds: readonly number[] = [canonicalTransactionId];

                while (isNotEmptyArray(parentIds)) {
                    const children = yield* findChildren(parentIds);
                    const isSyntheticCanonical = (child: (typeof children)[number]) =>
                        isDefined(child.consolidationType) && !isPreExistingCanonical(child);

                    members.push(...children.filter(child => !isSyntheticCanonical(child)));
                    parentIds = children.filter(isSyntheticCanonical).map(child => child.id);
                }

                return members;
            });

            return {
                rejectConsolidationGroup: Effect.fn('TransactionRejectedGroupRepository.rejectConsolidationGroup')(function* (
                    canonicalTransactionId: number,
                    isCanonicalRetained: boolean
                ) {
                    const foundMembers = yield* findGroupMembers(canonicalTransactionId, isCanonicalRetained);
                    const members = foundMembers.every(member => isDefined(member.syncId))
                        ? foundMembers
                        : yield* syncIdentityRepository
                              .backfill()
                              .pipe(Effect.andThen(findGroupMembers(canonicalTransactionId, isCanonicalRetained)));
                    const memberSyncIds = members.map(member => member.syncId).filter(isDefined);

                    if (!isNotEmptyArray(memberSyncIds) || memberSyncIds.length !== members.length) {
                        return;
                    }

                    const encodeSyncIds = (syncIds: readonly string[]) =>
                        Schema.encodeEffect(RejectedGroupMemberSyncIdsSchema)(Arr.sort(syncIds, Order.String)).pipe(Effect.orDie);
                    const groupKey = yield* encodeSyncIds(memberSyncIds);
                    const transferMemberSyncIds = yield* encodeSyncIds(
                        members
                            .filter(member => member.type === TransactionTypeEnum.TRANSFER)
                            .map(member => member.syncId)
                            .filter(isDefined)
                    );

                    yield* Db.query(db =>
                        db
                            .insert(TransactionRejectedGroupEntityTable)
                            .values(
                                members.map(({ id, syncZone }) => ({
                                    transactionId: id,
                                    syncZone,
                                    memberSyncIds: groupKey,
                                    transferMemberSyncIds
                                }))
                            )
                            .onConflictDoUpdate({
                                target: [
                                    TransactionRejectedGroupEntityTable.transactionId,
                                    TransactionRejectedGroupEntityTable.memberSyncIds
                                ],
                                set: { transferMemberSyncIds },
                                setWhere: ne(TransactionRejectedGroupEntityTable.transferMemberSyncIds, transferMemberSyncIds)
                            })
                    );
                }),

                findCanonicalsContainingRejectedGroup: Db.unsafeRead<{ readonly id: number }>(
                    `WITH RECURSIVE rejected_member_ancestors(member_sync_ids, member_sync_id, ancestor_id) AS (
                    SELECT rejected_group.member_sync_ids, member.sync_id, member.id
                    FROM transaction_rejected_groups rejected_group
                    CROSS JOIN json_each(rejected_group.member_sync_ids) rejected_member
                    CROSS JOIN transactions member ON member.sync_id = rejected_member.value AND member.deleted_at IS NULL
                    WHERE json_array_length(rejected_group.member_sync_ids) = 1 OR NOT ${REJECTED_GROUP_MEMBER_CONVERTED_TO_TRANSFER_SQL}
                    UNION
                    SELECT rejected_member_ancestors.member_sync_ids, rejected_member_ancestors.member_sync_id, ancestor.consolidation_parent_transaction_id
                    FROM rejected_member_ancestors
                    CROSS JOIN transactions ancestor ON ancestor.id = rejected_member_ancestors.ancestor_id
                    WHERE ancestor.consolidation_parent_transaction_id IS NOT NULL
                )
                SELECT DISTINCT canonical.id FROM rejected_member_ancestors
                CROSS JOIN transactions canonical ON canonical.id = rejected_member_ancestors.ancestor_id
                WHERE canonical.deleted_at IS NULL
                    AND canonical.consolidation_type IS NOT NULL
                    AND canonical.consolidation_type <> '${TransactionConsolidationTypeEnum.REFUND}'
                    AND canonical.consolidation_parent_transaction_id IS NULL
                    AND (json_array_length(rejected_member_ancestors.member_sync_ids) > 1 OR canonical.consolidation_type = '${TransactionConsolidationTypeEnum.ATM_CASH_WITHDRAWAL}')
                GROUP BY rejected_member_ancestors.member_sync_ids, canonical.id
                HAVING COUNT(DISTINCT rejected_member_ancestors.member_sync_id) = json_array_length(rejected_member_ancestors.member_sync_ids)`
                ),

                findIdsInRejectedGroups: Effect.fn('TransactionRejectedGroupRepository.findIdsInRejectedGroups')(function* (
                    transactionIds: readonly number[]
                ) {
                    if (!isNotEmptyArray(transactionIds)) {
                        return new Set<number>();
                    }

                    const transactionIdsJson = yield* Schema.encodeEffect(Schema.Finite.pipe(Schema.Array, Schema.fromJsonString))([
                        ...new Set(transactionIds)
                    ]).pipe(Effect.orDie);
                    const rows = yield* Db.unsafeRead<{ readonly id: number }>(
                        `WITH RECURSIVE candidate_tree(root_id, id) AS (
                        SELECT value, value FROM json_each(?)
                        UNION
                        SELECT candidate_tree.root_id, child.id FROM transactions child
                        INNER JOIN candidate_tree ON child.consolidation_parent_transaction_id = candidate_tree.id
                    )
                    SELECT DISTINCT candidate_tree.root_id AS id FROM candidate_tree
                    WHERE ${buildBlockingRejectedGroupMemberSql('candidate_tree.id')}`,
                        [transactionIdsJson]
                    );

                    return new Set(rows.map(({ id }) => id));
                }),

                hasRejectedGroup: Effect.fn('TransactionRejectedGroupRepository.hasRejectedGroup')(function* (
                    transactionIds: readonly number[]
                ) {
                    if (!isNotEmptyArray(transactionIds)) {
                        return false;
                    }

                    const rows = yield* Db.unsafeRead<{ readonly isAllowed: number }>(
                        `SELECT ${buildNotRejectedMembersSql(transactionIds.map(() => '?'))} AS isAllowed`,
                        [...transactionIds, ...transactionIds]
                    );

                    return rows.some(({ isAllowed }) => isAllowed === 0);
                })
            };
        })
    }
) {
    static readonly layer = Layer.effect(TransactionRejectedGroupRepository, TransactionRejectedGroupRepository.make).pipe(
        Layer.provide(SyncIdentityRepository.layer)
    );
}
