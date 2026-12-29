import { AccountBalanceRepository, Db, HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Equal from 'effect/Equal';
import * as Layer from 'effect/Layer';

import { HouseholdMembershipService } from '../../household/service/household-membership.service';
import { HouseholdShareService } from '../../share/service/household-share.service';
import { SyncSwitchStopEnum } from '../enum/sync-switch-stop.enum';
import { SyncSwitchStoppedError } from '../error/sync-switch-stopped.error';
import { SyncDocRepository } from '../repository/sync-doc.repository';

import { SyncRowWriter } from './sync-row-writer.service';

export class SyncSwitchService extends Context.Service<SyncSwitchService>()('@budgie/cloud-sync/SyncSwitchService', {
    make: Effect.gen(function* () {
        const accountBalanceRepository = yield* AccountBalanceRepository;
        const householdMembershipService = yield* HouseholdMembershipService;
        const householdShareService = yield* HouseholdShareService;
        const docRepository = yield* SyncDocRepository;
        const rowWriter = yield* SyncRowWriter;
        const stateTables = ['sync_record', 'sync_outbox', 'sync_pending', 'sync_zone_registry'];

        const findIds = (statement: string) =>
            Effect.map(Db.unsafeRead<{ readonly id: number }>(statement), rows => rows.map(({ id }) => id));

        const findWithoutOwner = (tableName: string) =>
            findIds(`SELECT id FROM ${tableName} item WHERE item.sync_zone = '${HOUSEHOLD_SYNC_ZONE}' AND NOT EXISTS (
                SELECT 1 FROM sync_record record WHERE record.sync_zone = item.sync_zone AND record.sync_id = item.sync_id
                    AND json_extract(record.payload, '$.encryptedFields.ownerId') IS NOT NULL)`);

        return {
            prepare: Effect.fn('SyncSwitchService.prepare')(
                function* () {
                    const sharedAccountIds = yield* householdShareService.findSharedAccountIds;
                    const sharedBudgetIds = yield* householdShareService.findSharedBudgetIds;
                    const isOwnerUnknown =
                        (yield* findWithoutOwner('accounts')).some(id => !sharedAccountIds.includes(id)) ||
                        (yield* findWithoutOwner('budgets')).some(id => !sharedBudgetIds.includes(id));

                    if (isOwnerUnknown) {
                        return yield* SyncSwitchStoppedError.make({ reason: SyncSwitchStopEnum.OWNER_UNKNOWN });
                    }

                    const accountIds = [
                        ...sharedAccountIds,
                        ...(yield* findIds(`SELECT id FROM accounts WHERE sync_zone = '${PERSONAL_SYNC_ZONE}'`))
                    ];
                    const balances = yield* accountBalanceRepository.getLedgerBalances(accountIds);

                    yield* householdShareService.setShareEverything(false);
                    yield* householdShareService.unshareAccounts(sharedAccountIds);
                    yield* Effect.forEach(sharedBudgetIds, budgetId => householdShareService.unshareBudget(budgetId), { discard: true });
                    yield* householdShareService.alignZones();
                    yield* householdMembershipService.dropHouseholdData();
                    yield* Db.mutation(
                        { type: 'delete', tables: stateTables },
                        Effect.forEach(stateTables, tableName => Db.query(db => db.$client.unsafe(`DELETE FROM ${tableName}`)), {
                            discard: true
                        })
                    );

                    const balancesAfter = yield* accountBalanceRepository.getLedgerBalances(accountIds);

                    if (!Equal.equals(balancesAfter, balances)) {
                        return yield* SyncSwitchStoppedError.make({ reason: SyncSwitchStopEnum.BALANCE_CHANGED });
                    }
                },
                effect => Db.transaction(effect)
            ),
            keepUnknown: docRepository.markUnknown,
            removeUnknown: Db.transaction(
                Effect.flatMap(docRepository.findUnknownIds, syncIds => rowWriter.remove(PERSONAL_SYNC_ZONE, syncIds))
            )
        };
    })
}) {
    static readonly layer = Layer.effect(SyncSwitchService, SyncSwitchService.make).pipe(
        Layer.provide([
            AccountBalanceRepository.layer,
            HouseholdMembershipService.layer,
            HouseholdShareService.layer,
            SyncDocRepository.layer,
            SyncRowWriter.layer
        ])
    );
}
