import { HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isNotEmptyArray, isNumber } from '@rnw-community/shared';

import { SyncAccountOwnershipRepository } from '../repository/sync-account-ownership.repository';
import { SyncApplyRepository } from '../repository/sync-apply.repository';
import { SyncMergeRepository } from '../repository/sync-merge.repository';
import { isMovedEntry } from '../utils/is-moved-entry.util';

import type { SyncRowInterface } from '../../mapping/interface/sync-row.interface';
import type { ChildSyncContextInterface } from '../interface/child-sync-context.interface';
import type { SyncEntrySetInputInterface } from '../interface/sync-entry-set-input.interface';
import type { SyncLocalRowInterface } from '../interface/sync-local-row.interface';

export class SyncEntryMoveService extends Context.Service<SyncEntryMoveService>()('@budgie/cloud-sync/SyncEntryMoveService', {
    make: Effect.gen(function* () {
        const repository = yield* SyncApplyRepository;
        const mergeRepository = yield* SyncMergeRepository;

        const ownershipRepository = yield* SyncAccountOwnershipRepository;

        const changesAccount =
            (rows: SyncEntrySetInputInterface['local']) =>
            ({ syncId, accountId, type, kind }: SyncEntrySetInputInterface['local'][number]) => {
                const match = rows.find(row => row['syncId'] === syncId);
                const side = isDefined(match) ? [match] : rows.filter(row => row['type'] === type && row['kind'] === kind);

                return !(isEmptyArray(side) ? rows : side).some(row => row['accountId'] === accountId);
            };

        const inspectMove = Effect.fn('SyncEntryMoveService.inspectMove')(function* (
            base: SyncEntrySetInputInterface['local'],
            server: SyncEntrySetInputInterface['server']
        ) {
            const destinations = server.filter(changesAccount(base));

            if (isEmptyArray(destinations)) {
                return { isServerMove: false, isOwned: false };
            }

            const sources = base.filter(changesAccount(server));
            const accounts = [...sources, ...destinations].map(row => row['accountId']);
            const isOwned =
                isNotEmptyArray(sources) && accounts.every(isNumber) && (yield* ownershipRepository.ownsMoveAccounts(new Set(accounts)));

            return { isServerMove: true, isOwned };
        });

        const staysInZone = Effect.fn('SyncEntryMoveService.staysInZone')(function* (
            server: SyncEntrySetInputInterface['server'],
            rows: readonly SyncRowInterface[],
            base: readonly SyncRowInterface[] | null
        ) {
            for (const [index, { syncId, syncZone, values }] of rows.entries()) {
                const account = server[index]['accountId'];
                const original = base?.find(row => row.syncId === syncId);
                const sameSide = (row: SyncRowInterface) =>
                    row.syncZone === syncZone && row.values['type'] === values['type'] && row.values['kind'] === values['kind'];
                const isSameZone = isDefined(original) ? original.syncZone === syncZone : base?.some(sameSide) === true;

                if (!isSameZone || !isNumber(account) || !(yield* repository.isAccountInZone(account, syncZone))) {
                    return false;
                }
            }

            return true;
        });

        const isAlignedAfterDeletion = Effect.fnUntraced(function* (
            originals: readonly SyncRowInterface[],
            server: SyncEntrySetInputInterface['server'],
            localRows: readonly SyncLocalRowInterface[]
        ) {
            const source = originals[0].references.find(reference => reference.column === 'accountId');
            const destination = server[0]['accountId'];

            return (
                isDefined(source) &&
                isNumber(destination) &&
                originals.every(
                    row =>
                        row.syncZone === PERSONAL_SYNC_ZONE &&
                        row.references.some(reference => reference.column === 'accountId' && reference.key === source.key)
                ) &&
                server.every(row => row['accountId'] === destination) &&
                localRows.every(
                    ({ sync_zone: zone, account_id: id, original_transaction_id: sourceId }) =>
                        zone === PERSONAL_SYNC_ZONE && id === destination && isDefined(sourceId)
                ) &&
                (yield* repository.isAccountInZone(destination, PERSONAL_SYNC_ZONE)) &&
                (yield* mergeRepository.isDeletedInCloud(source.key, PERSONAL_SYNC_ZONE))
            );
        });

        const canKeepMoveEdit = Effect.fn('SyncEntryMoveService.canKeepMoveEdit')(function* (
            { base, local, server, isSameIds }: Pick<SyncEntrySetInputInterface, 'base' | 'local' | 'server' | 'isSameIds'>,
            localRows: readonly SyncLocalRowInterface[],
            serverRows: readonly SyncRowInterface[],
            { baseEntries: originals, baseRows }: Pick<ChildSyncContextInterface, 'baseEntries' | 'baseRows'>
        ) {
            if (!isNotEmptyArray(base) || !isNotEmptyArray(originals) || base.length !== server.length || isEmptyArray(local)) {
                return false;
            }

            const targets = new Map(serverRows.map(({ syncId, syncZone }, index) => [syncId, { syncZone, entry: server[index] }]));
            const isDeletedSource = !isNumber(base[0]['accountId']);
            const externalId = [...baseRows.values()].find(row => row.tableName === 'transactions')?.values['externalId'];
            const isAligned = (row: SyncRowInterface, index: number) => {
                const target = targets.get(row.syncId);
                const original = base[index];

                if (target?.syncZone !== row.syncZone) {
                    return false;
                }

                if (!isSameIds) {
                    return isDeletedSource && isMovedEntry(original, target.entry, null, false);
                }

                const current = local.find(entry => entry['syncId'] === row.syncId);
                const matchesStructure = (field: string) =>
                    (current?.[field] ?? null) === (original[field] ?? null) && (target.entry[field] ?? null) === (original[field] ?? null);

                return (
                    isDefined(current) &&
                    (isDeletedSource || (isNumber(original['accountId']) && current['accountId'] === original['accountId'])) &&
                    ['type', 'kind', 'sequence', 'deletedAt'].every(matchesStructure) &&
                    current['exchangeRate'] === original['exchangeRate'] &&
                    (target.entry['exchangeRate'] === original['exchangeRate'] ||
                        isMovedEntry({ ...original, categoryId: target.entry['categoryId'] }, target.entry, externalId, false))
                );
            };

            if (
                targets.size !== base.length ||
                new Set(originals.map(row => row.syncId)).size !== base.length ||
                !originals.every(isAligned)
            ) {
                return false;
            }

            if (isDeletedSource) {
                return yield* isAlignedAfterDeletion(originals, server, localRows);
            }

            return originals.every(row => row.syncZone === HOUSEHOLD_SYNC_ZONE) && (yield* staysInZone(server, serverRows, originals));
        });

        return { inspectMove, staysInZone, canKeepMoveEdit };
    })
}) {
    static readonly layer = Layer.effect(SyncEntryMoveService, SyncEntryMoveService.make).pipe(
        Layer.provide([SyncAccountOwnershipRepository.layer, SyncApplyRepository.layer, SyncMergeRepository.layer])
    );
}
