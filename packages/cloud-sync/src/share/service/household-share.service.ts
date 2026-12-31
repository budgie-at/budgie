import { Db, HOUSEHOLD_SYNC_ZONE, OWN_SYNC_ZONES, PERSONAL_SYNC_ZONE, SyncZoneRegistryRepository } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';

import { syncAccountBalanceRefresherLayer } from '../../apply/layer/sync-account-balance-refresher.layer';
import { isOwnZoneName } from '../../engine/utils/is-own-zone-name.util';
import { SyncFamilyCopyService } from '../../own/service/sync-family-copy.service';
import { HouseholdShareStateEnum } from '../enum/household-share-state.enum';
import { HouseholdShareRepository } from '../repository/household-share.repository';

import { HouseholdZoneMoveService } from './household-zone-move.service';

import type { HouseholdShareEverythingStateInterface } from '../interface/household-share-everything-state.interface';
import type { HouseholdShareStatusInterface } from '../interface/household-share-status.interface';

type SharedTableType = 'accounts' | 'budgets';

export class HouseholdShareService extends Context.Service<HouseholdShareService>()('@budgie/cloud-sync/HouseholdShareService', {
    make: Effect.gen(function* () {
        const repository = yield* HouseholdShareRepository;
        const zoneMoveService = yield* HouseholdZoneMoveService;
        const zoneRegistryRepository = yield* SyncZoneRegistryRepository;
        const familyCopyService = yield* SyncFamilyCopyService;

        const isSwitched = zoneRegistryRepository.findByLabel(PERSONAL_SYNC_ZONE).pipe(Effect.map(zone => isOwnZoneName(zone?.zoneName)));

        const isAvailable = Effect.gen(function* () {
            const household = yield* zoneRegistryRepository.findByLabel(HOUSEHOLD_SYNC_ZONE);

            return isDefined(household) && (!(yield* isSwitched) || (yield* familyCopyService.findSharing()).isMember);
        });

        const findSharedIds = Effect.fnUntraced(function* (tableName: SharedTableType) {
            if (yield* isSwitched) {
                const { syncIds } = yield* familyCopyService.findSharing();

                return yield* repository.findOwnIds(tableName, syncIds);
            }

            return yield* tableName === 'accounts'
                ? repository.findAccountIdsSharedByThisUser(HOUSEHOLD_SYNC_ZONE)
                : repository.findBudgetIdsSharedByThisUser(HOUSEHOLD_SYNC_ZONE);
        });

        const findSharedAccountIds = findSharedIds('accounts');
        const findSharedBudgetIds = findSharedIds('budgets');

        const findFamilyIds = (accountIds: readonly number[], sourceZone?: string) =>
            Effect.flatMap(isSwitched, isCopied =>
                isCopied ? Effect.succeed(accountIds) : repository.findFamilyAccountIds(accountIds, sourceZone)
            );

        const isEveryAccountShared = Effect.zipWith(
            repository.findLiveAccountIds,
            findSharedAccountIds,
            (liveIds, sharedIds) => isNotEmptyArray(liveIds) && liveIds.every(id => sharedIds.includes(id))
        );

        const shareCopies = (tableName: SharedTableType, syncIds: readonly string[], isShared: boolean) =>
            Db.mutation(
                { type: 'update', tables: [tableName] },
                Db.transaction(Effect.forEach(syncIds, syncId => familyCopyService.share(syncId, isShared), { discard: true }))
            );

        const requireHousehold = Effect.fnUntraced(function* () {
            if (!(yield* isAvailable)) {
                return yield* Effect.die(new Error('No household exists on this device'));
            }
        });

        const moveAccountRows = Effect.fn('HouseholdShareService.moveAccountRows')(function* (
            family: readonly number[],
            from: string,
            to: string,
            ownedIds: ReadonlySet<number> | null
        ) {
            const isCopied = yield* isSwitched;
            const accounts = (yield* repository.findAccounts(family)).filter(
                account => account.syncZone === (isCopied ? PERSONAL_SYNC_ZONE : from) && (!isDefined(ownedIds) || ownedIds.has(account.id))
            );

            if (isEmptyArray(accounts)) {
                return null;
            }

            if (isCopied) {
                yield* shareCopies(
                    'accounts',
                    accounts.map(({ syncId }) => syncId),
                    to === HOUSEHOLD_SYNC_ZONE
                );

                return null;
            }

            return yield* zoneMoveService.moveAccounts(accounts, from, to);
        });

        const moveBudget = Effect.fn('HouseholdShareService.moveBudget')(function* (
            budgetId: number,
            from: string,
            to: string,
            ownedIds: ReadonlySet<number> | null
        ) {
            const budget = yield* repository.findBudget(budgetId);
            const isCopied = yield* isSwitched;
            const sourceZone = isCopied ? PERSONAL_SYNC_ZONE : from;

            if (!isDefined(budget) || budget.syncZone !== sourceZone || (isDefined(ownedIds) && !ownedIds.has(budgetId))) {
                return;
            }

            if (isCopied) {
                yield* shareCopies('budgets', [budget.syncId], to === HOUSEHOLD_SYNC_ZONE);

                return;
            }

            yield* zoneMoveService.moveBudget(budget, from, to);
        });

        const applyShareEverything = Effect.fn('HouseholdShareService.applyShareEverything')(function* () {
            const isSharingEverything = yield* repository.findShareEverything;
            const isHouseholdAvailable = yield* isAvailable;

            if (isSharingEverything && isHouseholdAvailable) {
                const personalAccountIds = yield* repository.findPersonalAccountIds;

                yield* moveAccountRows(personalAccountIds, PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE, null).pipe(
                    Effect.flatMap(zoneMoveService.alignMovedAccounts)
                );
            }
        });

        const shareApprovedFamily = Effect.fnUntraced(
            function* (accountIds: readonly number[], approved: ReadonlySet<number>) {
                yield* requireHousehold();
                const sharedIds = yield* findSharedAccountIds;
                const family = (yield* findFamilyIds(accountIds, PERSONAL_SYNC_ZONE)).filter(id => !sharedIds.includes(id));

                if (family.some(id => !approved.has(id))) {
                    return { pending: family, moved: null };
                }

                const moved = yield* moveAccountRows(family, PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE, null);

                return { pending: null, moved };
            },
            effect => Db.transaction(effect)
        );

        const shareAccountsWithConfirmation = Effect.fn('HouseholdShareService.shareAccountsWithConfirmation')(function* (
            accountIds: readonly number[],
            confirmExpansion: Effect.Effect<boolean>
        ) {
            let result = yield* shareApprovedFamily(accountIds, new Set(accountIds));

            while (isDefined(result.pending) && (yield* confirmExpansion)) {
                result = yield* shareApprovedFamily(accountIds, new Set(result.pending));
            }

            yield* zoneMoveService.alignMovedAccounts(result.moved);
        });

        const shareAccounts = (accountIds: readonly number[]) => shareAccountsWithConfirmation(accountIds, Effect.succeed(true));

        const unshareAccounts = Effect.fn('HouseholdShareService.unshareAccounts')(
            function* (accountIds: readonly number[]) {
                const sharedIds = yield* findSharedAccountIds;
                const family = yield* findFamilyIds(accountIds);

                return yield* moveAccountRows(family, HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE, new Set(sharedIds));
            },
            effect => Db.transaction(effect).pipe(Effect.flatMap(zoneMoveService.alignMovedAccounts))
        );

        const resolveShareState = (syncZone: string | undefined, id: number, sharedIds: readonly number[]) => {
            if (isDefined(syncZone) && !OWN_SYNC_ZONES.includes(syncZone)) {
                return HouseholdShareStateEnum.SHARED_BY_OTHER;
            }

            if (sharedIds.includes(id)) {
                return HouseholdShareStateEnum.SHARED_BY_ME;
            }

            return syncZone === HOUSEHOLD_SYNC_ZONE ? HouseholdShareStateEnum.SHARED_BY_OTHER : HouseholdShareStateEnum.PRIVATE;
        };

        return {
            isAvailable,
            findShareEverythingState: Effect.fn('HouseholdShareService.findShareEverythingState')(function* () {
                const isHouseholdAvailable = yield* isAvailable;
                const includesLaterAccounts = !(yield* isSwitched);
                const isEnabled = yield* includesLaterAccounts ? repository.findShareEverything : isEveryAccountShared;

                return {
                    isAvailable: isHouseholdAvailable,
                    isEnabled,
                    includesLaterAccounts
                } satisfies HouseholdShareEverythingStateInterface;
            }),
            findAccountShareStatus: Effect.fn('HouseholdShareService.findAccountShareStatus')(function* (accountId: number) {
                const accounts = yield* repository.findAccounts([accountId]);
                const sharedIds = yield* findSharedAccountIds;

                return {
                    isAvailable: yield* isAvailable,
                    state: resolveShareState(accounts.at(0)?.syncZone, accountId, sharedIds)
                } satisfies HouseholdShareStatusInterface;
            }),
            findBudgetShareStatus: Effect.fn('HouseholdShareService.findBudgetShareStatus')(function* (budgetId: number) {
                const budget = yield* repository.findBudget(budgetId);
                const sharedIds = yield* findSharedBudgetIds;

                return {
                    isAvailable: yield* isAvailable,
                    state: resolveShareState(budget?.syncZone, budgetId, sharedIds)
                } satisfies HouseholdShareStatusInterface;
            }),
            findPrivateSideOwnerName: repository.findPrivateSideOwnerName,
            shareAccountsWithConfirmation,
            findSharedAccountIds,
            findSharedBudgetIds,
            shareAccount: (accountId: number) => shareAccounts([accountId]),
            unshareAccount: (accountId: number) => unshareAccounts([accountId]),
            shareAccounts,
            unshareAccounts,
            setShareEverything: Effect.fn('HouseholdShareService.setShareEverything')(function* (isEnabled: boolean) {
                if (isEnabled) {
                    yield* requireHousehold();
                }

                if (yield* isSwitched) {
                    const accountIds = yield* isEnabled ? repository.findLiveAccountIds : findSharedAccountIds;
                    const target = isEnabled ? HOUSEHOLD_SYNC_ZONE : PERSONAL_SYNC_ZONE;

                    yield* moveAccountRows(accountIds, PERSONAL_SYNC_ZONE, target, null);
                } else {
                    yield* repository.setShareEverything(isEnabled);
                    yield* applyShareEverything();
                }
            }),
            shareBudget: Effect.fn('HouseholdShareService.shareBudget')(function* (budgetId: number) {
                yield* requireHousehold();
                yield* moveBudget(budgetId, PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE, null);
            }),
            unshareBudget: Effect.fn('HouseholdShareService.unshareBudget')(function* (budgetId: number) {
                const sharedIds = yield* findSharedBudgetIds;

                yield* moveBudget(budgetId, HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE, new Set(sharedIds));
            }),
            moveLabelsToPersonal: zoneMoveService.moveLabelsToPersonal,
            alignZones: zoneMoveService.alignZones,
            reconcile: Effect.fn('HouseholdShareService.reconcile')(function* () {
                yield* applyShareEverything();
                yield* zoneMoveService.alignZones();
            })
        };
    })
}) {
    static readonly layer = Layer.effect(HouseholdShareService, HouseholdShareService.make).pipe(
        Layer.provide([
            HouseholdShareRepository.layer,
            HouseholdZoneMoveService.layer,
            SyncZoneRegistryRepository.layer,
            SyncFamilyCopyService.layer.pipe(Layer.provide(syncAccountBalanceRefresherLayer))
        ])
    );
}
