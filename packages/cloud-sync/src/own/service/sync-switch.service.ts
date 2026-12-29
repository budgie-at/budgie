import { AccountBalanceRepository, Db, HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Equal from 'effect/Equal';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { SyncAccountBalanceRefresher } from '../../apply/service/sync-account-balance-refresher.service';
import { HouseholdMembershipService } from '../../household/service/household-membership.service';
import { HouseholdShareRepository } from '../../share/repository/household-share.repository';
import { HouseholdShareService } from '../../share/service/household-share.service';
import { SyncSwitchStopEnum } from '../enum/sync-switch-stop.enum';
import { SyncSwitchStoppedError } from '../error/sync-switch-stopped.error';
import { SyncDocRepository } from '../repository/sync-doc.repository';
import { SyncRowRepository } from '../repository/sync-row.repository';

import { SyncOwnRecordService } from './sync-own-record.service';
import { SyncRowWriter } from './sync-row-writer.service';

export class SyncSwitchService extends Context.Service<SyncSwitchService>()('@budgie/cloud-sync/SyncSwitchService', {
    make: Effect.gen(function* () {
        const accountBalanceRepository = yield* AccountBalanceRepository;
        const householdMembershipService = yield* HouseholdMembershipService;
        const householdShareService = yield* HouseholdShareService;
        const shareRepository = yield* HouseholdShareRepository;
        const balanceRefresher = yield* SyncAccountBalanceRefresher;
        const docRepository = yield* SyncDocRepository;
        const rowRepository = yield* SyncRowRepository;
        const rowWriter = yield* SyncRowWriter;
        const ownRecordService = yield* SyncOwnRecordService;
        const stateTables = ['sync_record', 'sync_outbox', 'sync_pending', 'sync_zone_registry'];

        const findIds = (statement: string) =>
            Effect.map(Db.unsafeRead<{ readonly id: number }>(statement), rows => rows.map(({ id }) => id));

        const findWithoutOwner = (tableName: string) =>
            findIds(`SELECT id FROM ${tableName} item WHERE item.sync_zone = '${HOUSEHOLD_SYNC_ZONE}' AND NOT EXISTS (
                SELECT 1 FROM sync_record record INNER JOIN settings ON settings.cloud_user_record_name <> ''
                WHERE record.sync_zone = item.sync_zone AND record.sync_id = item.sync_id
                    AND json_extract(record.payload, '$.encryptedFields.ownerId') IS NOT NULL)`);

        const findBalances = Effect.fnUntraced(function* (accountIds: readonly number[]) {
            yield* balanceRefresher.refresh(accountIds);

            const stored = yield* accountBalanceRepository.getByAccountIds([...accountIds]);
            const days = yield* accountBalanceRepository.getDailyLedgerChanges(accountIds);

            return { days, stored: new Map(stored.map(({ accountId, amount }) => [accountId, amount])) };
        });

        const keepLabels = Effect.fnUntraced(function* (tableName: string) {
            for (const { id, ownId, isSameRow } of yield* shareRepository.findSharedLabels(tableName)) {
                const [keptId, mergedId] = isSameRow === 1 ? [ownId ?? id, id] : [id, ownId];

                if (isDefined(mergedId)) {
                    yield* shareRepository.repointLabelReferences(tableName, mergedId, keptId);
                    yield* rowRepository.removeRows(tableName, [mergedId]);
                }

                yield* shareRepository.setZone(tableName, [keptId], PERSONAL_SYNC_ZONE);
            }
        });

        const keepRules = Effect.gen(function* () {
            const ruleIds = (yield* shareRepository.findRulesWithoutSharedAccount).map(({ id }) => id);

            yield* shareRepository.setZone('rules', ruleIds, PERSONAL_SYNC_ZONE);
            yield* shareRepository.setChildZone('rule_conditions', 'rule_id', ruleIds, PERSONAL_SYNC_ZONE);
            yield* shareRepository.setChildZone('rule_actions', 'rule_id', ruleIds, PERSONAL_SYNC_ZONE);
        });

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

                    const waitingIds = yield* findIds('SELECT id FROM sync_pending LIMIT 1');

                    if (isNotEmptyArray(waitingIds)) {
                        return yield* SyncSwitchStoppedError.make({ reason: SyncSwitchStopEnum.RECORDS_WAITING });
                    }

                    const accountIds = [
                        ...sharedAccountIds,
                        ...(yield* findIds(`SELECT id FROM accounts WHERE sync_zone = '${PERSONAL_SYNC_ZONE}'`))
                    ];
                    const balances = yield* findBalances(accountIds);

                    yield* householdShareService.setShareEverything(false);
                    yield* householdShareService.unshareAccounts(sharedAccountIds);
                    yield* Effect.forEach(sharedBudgetIds, budgetId => householdShareService.unshareBudget(budgetId), { discard: true });
                    yield* householdShareService.alignZones();
                    yield* keepLabels('categories');
                    yield* keepLabels('tags');
                    yield* keepRules;
                    yield* householdMembershipService.dropHouseholdData();
                    yield* Db.mutation(
                        { type: 'delete', tables: stateTables },
                        Effect.forEach(stateTables, tableName => Db.query(db => db.$client.unsafe(`DELETE FROM ${tableName}`)), {
                            discard: true
                        })
                    );

                    const balancesAfter = yield* findBalances(accountIds);

                    if (!Equal.equals(balancesAfter, balances)) {
                        return yield* SyncSwitchStoppedError.make({ reason: SyncSwitchStopEnum.BALANCE_CHANGED });
                    }
                },
                effect => Db.transaction(effect)
            ),
            keepUnknown: docRepository.markUnknown,
            removeUnknown: Db.transaction(
                Effect.gen(function* () {
                    let known: readonly string[] = [];
                    let unknown = yield* docRepository.findUnknownIds;

                    while (unknown.length !== known.length) {
                        known = unknown;
                        yield* ownRecordService.absorb();
                        yield* docRepository.markNamedUnknown;
                        unknown = yield* docRepository.findUnknownIds;
                    }

                    yield* rowWriter.remove(PERSONAL_SYNC_ZONE, unknown);
                })
            )
        };
    })
}) {
    static readonly layer = Layer.effect(SyncSwitchService, SyncSwitchService.make).pipe(
        Layer.provide([
            AccountBalanceRepository.layer,
            HouseholdMembershipService.layer,
            HouseholdShareService.layer,
            HouseholdShareRepository.layer,
            SyncDocRepository.layer,
            SyncOwnRecordService.layer,
            SyncRowRepository.layer,
            SyncRowWriter.layer
        ])
    );
}
