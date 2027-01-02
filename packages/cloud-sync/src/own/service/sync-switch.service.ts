import {
    AccountBalanceRepository,
    AccountTypeEnum,
    Db,
    ExternalSourceEnum,
    HOUSEHOLD_SYNC_ZONE,
    MOVED_ENTRIES_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    SyncStatusEnum,
    TransactionConsolidationRepository,
    isPreExistingCanonical
} from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Equal from 'effect/Equal';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';

import { HouseholdMembershipService } from '../../household/service/household-membership.service';
import { HouseholdShareRepository } from '../../share/repository/household-share.repository';
import { HouseholdShareService } from '../../share/service/household-share.service';
import { SyncSwitchStopEnum } from '../enum/sync-switch-stop.enum';
import { SyncSwitchStoppedError } from '../error/sync-switch-stopped.error';
import { SyncDocRepository } from '../repository/sync-doc.repository';
import { SyncMarkRepository } from '../repository/sync-mark.repository';
import { SyncRowRepository } from '../repository/sync-row.repository';

import { SyncOwnRecordService } from './sync-own-record.service';
import { SyncRowWriter } from './sync-row-writer.service';

import type { SyncStoredDocInterface } from '../interface/sync-stored-doc.interface';

export class SyncSwitchService extends Context.Service<SyncSwitchService>()('@budgie/cloud-sync/SyncSwitchService', {
    make: Effect.gen(function* () {
        const accountBalanceRepository = yield* AccountBalanceRepository;
        const householdMembershipService = yield* HouseholdMembershipService;
        const householdShareService = yield* HouseholdShareService;
        const shareRepository = yield* HouseholdShareRepository;
        const docRepository = yield* SyncDocRepository;
        const markRepository = yield* SyncMarkRepository;
        const rowRepository = yield* SyncRowRepository;
        const rowWriter = yield* SyncRowWriter;
        const ownRecordService = yield* SyncOwnRecordService;
        const consolidationRepository = yield* TransactionConsolidationRepository;
        const stateTables = ['sync_record', 'sync_outbox', 'sync_pending', 'sync_zone_registry'];

        const findIds = (statement: string) =>
            Effect.map(Db.unsafeRead<{ readonly id: number }>(statement), rows => rows.map(({ id }) => id));

        const findWithoutOwner = (tableName: string) =>
            findIds(`SELECT id FROM ${tableName} item WHERE item.sync_zone = '${HOUSEHOLD_SYNC_ZONE}' AND NOT EXISTS (
                SELECT 1 FROM sync_record record INNER JOIN settings ON settings.cloud_user_record_name <> ''
                WHERE record.sync_zone = item.sync_zone AND record.sync_id = item.sync_id
                    AND json_extract(record.payload, '$.encryptedFields.ownerId') IS NOT NULL)`);

        const findBalances = Effect.fnUntraced(function* (accountIds: readonly number[]) {
            const debtAccounts = yield* Db.query(db =>
                db.query.AccountEntityTable.findMany({ where: { id: { in: [...accountIds] }, type: AccountTypeEnum.DEBT } })
            );
            const debts = yield* accountBalanceRepository.getDebtLedgerBalances(debtAccounts);
            const days = yield* accountBalanceRepository.getDailyLedgerChanges(accountIds);

            return { debts, days };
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

        const prepare = Effect.gen(function* () {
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
        });

        const removeUndoneMerges = Effect.fnUntraced(function* (records: readonly SyncStoredDocInterface[]) {
            const known = new Set(records.map(({ syncId }) => syncId));
            const undone = (yield* docRepository.findLinks([...known])).filter(
                link => known.has(link.source) && !known.has(link.parent) && !isPreExistingCanonical(link)
            );
            const merges = yield* Effect.filter(undone, ({ parentId }) =>
                Effect.map(consolidationRepository.isRetypedTransfer(parentId), isRetyped => !isRetyped)
            );

            yield* rowWriter.remove(PERSONAL_SYNC_ZONE, [...new Set(merges.map(({ parent }) => parent))]);
        });

        const forgetBankBalances = Db.mutation(
            { type: 'update', tables: ['bank_syncs'] },
            Db.query(db =>
                db.$client
                    .unsafe(`UPDATE bank_syncs SET setup_balance = CASE WHEN mode = 'BACKWARD' THEN setup_balance END, balance_adjustment_transaction_id = NULL, reconciled_at = NULL,
                    reconciled_balance = NULL, reconciliation_transaction_id = NULL`)
            )
        );

        const rewindBankImports = (syncIds: readonly string[]) => {
            const oldest = `(SELECT account.id AS accountId, account.integration_id AS integrationId, MIN(item.operated_at) AS at FROM transactions item
                INNER JOIN transaction_entries line ON COALESCE(line.original_transaction_id, line.transaction_id) = item.id
                INNER JOIN accounts imported ON imported.id = line.account_id
                INNER JOIN accounts account ON account.id = imported.id
                    OR (imported.external_source = '${ExternalSourceEnum.BINANCE}' AND account.integration_id = imported.integration_id)
                WHERE item.sync_zone = ?1 AND item.external_id IS NOT NULL AND item.sync_id IN (SELECT value FROM json_each(?2))
                GROUP BY account.id) oldest`;
            const parameters = [PERSONAL_SYNC_ZONE, JSON.stringify(syncIds)];

            return Db.mutation(
                { type: 'update', tables: ['bank_syncs', 'bank_integrations'] },
                Db.query(db =>
                    db.$client.unsafe(
                        `UPDATE bank_syncs SET status = IIF(status = '${SyncStatusEnum.SYNCING}', '${SyncStatusEnum.IDLE}', status),
                            forward_sync_from_at = IIF(mode = 'BACKWARD', forward_sync_from_at, MIN(COALESCE(forward_sync_from_at, oldest.at), oldest.at)),
                            forward_synced_at = IIF(provider IN ('${ExternalSourceEnum.MONOBANK}', '${ExternalSourceEnum.ENABLE_BANKING}'), NULL, MIN(forward_synced_at, oldest.at)),
                            backward_sync_from_at = IIF(mode = 'BACKWARD', forward_sync_from_at, backward_sync_from_at),
                            backward_synced_at = IIF(mode = 'BACKWARD', NULL, backward_synced_at), binance_trade_cursor = NULL
                        FROM ${oldest} WHERE bank_syncs.account_id = oldest.accountId`,
                        parameters
                    )
                ).pipe(
                    Effect.andThen(
                        Db.query(db =>
                            db.$client.unsafe(
                                `UPDATE bank_integrations SET history_progress = NULL WHERE id IN (SELECT oldest.integrationId FROM ${oldest})`,
                                parameters
                            )
                        )
                    )
                )
            );
        };

        const hasWaitingRecords = Effect.map(
            findIds(`SELECT id FROM sync_pending
                UNION ALL SELECT 1 AS id FROM sync_record WHERE sync_zone = '${MOVED_ENTRIES_SYNC_ZONE}' LIMIT 1`),
            isNotEmptyArray
        );

        const hasUnreadChanges = Effect.map(
            findIds(`SELECT id FROM sync_outbox WHERE sync_zone = '${PERSONAL_SYNC_ZONE}' LIMIT 1`),
            isNotEmptyArray
        );

        const load = Effect.fnUntraced(function* (records: readonly SyncStoredDocInterface[]) {
            if (isEmptyArray(records) && (yield* hasWaitingRecords)) {
                return yield* SyncSwitchStoppedError.make({ reason: SyncSwitchStopEnum.RECORDS_WAITING });
            }

            yield* prepare;

            if (isNotEmptyArray(records)) {
                yield* forgetBankBalances;
                yield* removeUndoneMerges(records);
                yield* ownRecordService.receive(records);

                const unreadableIds = yield* findIds(`SELECT id FROM sync_pending WHERE missing_record_type = 'unreadable' LIMIT 1`);

                if (isNotEmptyArray(unreadableIds)) {
                    return yield* SyncSwitchStoppedError.make({ reason: SyncSwitchStopEnum.RECORDS_WAITING });
                }
            }
        });

        return {
            hasWaitingRecords,
            hasUnreadChanges,
            addToZone: Effect.fn('SyncSwitchService.addToZone')(function* (records: readonly SyncStoredDocInterface[]) {
                yield* Db.transaction(Effect.andThen(load(records), markRepository.markUnknown));
            }),
            replaceWithZone: Effect.fn('SyncSwitchService.replaceWithZone')(function* (records: readonly SyncStoredDocInterface[]) {
                yield* Db.transaction(
                    Effect.gen(function* () {
                        yield* load(records);

                        const unknownIds = yield* markRepository.findUnknownIds;

                        yield* rewindBankImports(unknownIds);
                        yield* rowWriter.remove(PERSONAL_SYNC_ZONE, unknownIds);
                    })
                );
            })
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
            SyncMarkRepository.layer,
            SyncOwnRecordService.layer,
            SyncRowRepository.layer,
            SyncRowWriter.layer,
            TransactionConsolidationRepository.layer
        ])
    );
}
