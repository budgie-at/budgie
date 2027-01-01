# Cloud Sync Package

iCloud sync domain logic: record mapping, upload, apply, restore reconciliation, household sharing and the sync engine. The native `ICloud` module, the concrete transport, the state file and every atom and toast stay in `packages/app`; this package only declares ports for them.

## Commands

```bash
bun run build                    # Build package
bun run ts                       # Native TypeScript 7 check
bun run lint                     # Oxlint (incl. local `lint-rules/` plugin)
```

Integration verification lives in `tests/sync-tests/src/scenarios/cloud-sync/` and runs with `bun run --filter @budgie-at/sync-tests test`.

## Structure

```
src/
├── index.ts          # Public exports
├── mapping/          # Aggregate <-> sync record encoding, decoding, record definitions
├── upload/           # SyncUploadService: pending outbox -> upload batches, acknowledgement
├── apply/            # SyncApplyService + unit/derived-matcher services, merge utils, balance refresher layer
├── reconciliation/   # SyncRestoreReconciliationService
├── outbox/           # SyncOutboxRepository
├── share/            # HouseholdShareService and repository
├── household/        # HouseholdMembershipService, household enums
├── own/              # Records per person and copies for the family (see "Own records")
├── automation/       # SyncAutomationService (post-apply rules, consolidation, recurring) and the embedding-boost port
├── transport/        # iCloud wire enums, interfaces and types shared with the native module
└── engine/           # Sync engine
    ├── port/         # Host ports the app implements
    ├── service/      # Engine services
    ├── layer/        # cloudSyncDomainLayer shared by the engine services
    ├── enum/ interface/ type/ constant/ error/ utils/
```

Tables, entities, zone constants, identity helpers and the plain repositories the app reads directly (`SyncRecordRepository`, `SyncZoneRegistryRepository`, `SyncIdentityRepository`, `SyncResetRepository`, ...) stay in `@budgie/contracts`.

## Synced schema version

Any change that adds or changes a synced record type, column or enum value bumps `SYNC_RECORD_SCHEMA_VERSION` in the same PR and adds an entry under the new number to `test/sync-schema.snapshot.json`, never editing an existing entry; `test/sync-schema-version.test.ts` compares the decoders with the current entry. To add the entry, copy the previous one under the new number and apply the differences the failing test prints. The test cannot see the payload markers written outside the decoders (`movedTo`, `movedFrom`, `ownerId`, `privateOwnerName`); renaming or adding one needs the same bump. Older builds then pause the zone with "update required" instead of dropping records or stripping values. A paused zone stays on hold until the next engine start, even if the newer record goes away sooner: that start replays the held records before anything is uploaded or reconciled.

## Device version

`SYNC_DEVICE_VERSION` is written only as the `schemaVersion` of this device's `SyncDevice` record. It never pauses a zone. Bump it when builds with the same `SYNC_RECORD_SCHEMA_VERSION` would keep undoing each other's changes: devices with the new build then show a warning in the iCloud settings while another device that synced in the last 7 days has a lower number. Keep it at or above `SYNC_RECORD_SCHEMA_VERSION`. Family members' devices use another Apple Account and are not covered.

## Own records

`own/` is the family sync redesign: one iCloud zone per person for every synced record type, and calculated copies for the family.

The zone name in the `personal` row of `sync_zone_registry` tells which sync a phone uses: `Personal` is the old sync, `personal-v3-<id>` the new one, and `personal-v3-lost` a phone of the new sync that waits for another zone. `CloudSyncSessionState.isSwitched()` reads it. The old sync stays until every phone has switched. On the wire a record is one `SyncDoc` with a JSON `doc`; family copies in `household-v3` are named `copy/<person>/<syncId>`, because iCloud refuses names that start with `_`.

- `SyncOwnRecordService`: my zone. A record is `{ unit: [value, stamp] }`; `absorb` turns local changes into waiting units, `receive` merges downloaded ones, and the later stamp wins per unit. Changes by hand rank above automatic ones; the rank of a budget limit is the time of its last change by hand. A record that cannot be read gets its own mark with the changed column `sync_id`, which matches no unit: every `absorb` finds it again, but nothing in it counts as edited. Payments are read through `resolveSyncAccounts`, which follows what happened to their accounts: a transfer with an external account reads as an income or expense of the other account, also when a later edit from another phone still names both.
- `SyncFamilyCopyService`: the family zone. Each person publishes copies calculated from their own confirmed records and only reads the copies of others. The share switches call `HouseholdShareService`, which moves rows on the old sync and calls `share` here on the new one, once the own membership is in iCloud. There "share all" covers the accounts of that moment.
- `SyncRowReader`: reads synced rows and their lines from SQL as wire fields.
- `SyncRowWriter`: the only place that writes synced rows to SQL. A record whose references have not arrived waits in `sync_pending`. An action of a rule goes away with its deleted or merged category or tag.
- `SyncSwitchService`: moves a phone from today's sync to its own zone in one transaction, and undoes everything when a balance would change. The first phone and a restored backup use `addToZone`, every other phone `replaceWithZone` with the complete content of the zone. Records still waiting in `sync_pending` stop a phone from starting a zone, but not from taking a finished one.

## Engine services

`CloudSyncService` is the public entry point. It owns scheduling (`start`, foreground, periodic fetch, local-write drain) and exposes the handlers of the services below, which share one `CloudSyncSessionState`:

- `CloudSyncSessionState`: the single owner of mutable engine state (session `Ref`, zones, pushed/held/failed/quota keys, paused zones, lock) and its publication to the host. Each engine start gets a new entry in `engineRuns`; events that a stopped or replaced engine left in the queue are dropped (`lockedEvent`), and the answer to a save on its way when an engine stopped does not count for a newer one (`lateKeys`). It also knows whether a zone was read: `startRead` begins with every `syncNow`, the transport puts `SYNC_FINISHED` into the same queue as its events, and `finishRead` counts only the latest start. `invalidateRead` asks for another one. A failed batch blocks its own scope until the engine restarts.
- `CloudSyncOwnService`: moves records between iCloud and `own/`: fetched records, uploads (up to 2,000 records on their way, read 200 at a time and never past a step of `findWaiting` that is still unanswered), answers, and the `switch` record. `uploadCopies` is the one place that decides whether copies may leave: the family zone was read since the engine started; the own zone was read (`isFetched`) since the app last went to the background, since the last automatic fetch began, since the last news about the own copies or the sharing record, and since the last own record or batch of copies this phone sent; and the own membership and sharing records, read again from iCloud, match what this phone knows. While iCloud refuses an own record, only removals leave.
- `CloudSyncDrainService`: outbox drain into the transport, side records (meta, device heartbeat), `stopEngineUnlocked`, and `triggerSyncNow` (mapping `ACCOUNT_UNAVAILABLE` to `PAUSED_SIGNED_OUT`, `QUOTA_EXCEEDED` to `isQuotaExceeded`, and other non-transient `syncNow` failures under `CloudSyncStageEnum.SYNC`).
- `CloudSyncHouseholdService`: household join, discovery, share events, end/leave/stop and the shared engine. `isHouseholdCleanupPending` is stored before the owner ends a family; the family then ends on this phone and its zone is deleted, now or at the next start or foreground, but only in the iCloud account the data belongs to and only while the zone has no active share. An active share means a family that goes on or a newer one, so the flag is dropped, and the own zone is read from the start if the family is not known here. Stopping fails in any other iCloud account before anything ends. The owner's household is registered once its share exists (`SHARE_CHANGED` with `SAVED`, or discovery). On the new sync an invitation without an active share therefore starts a new family: what is left of the former one ends here and its zone is deleted first.
- `CloudSyncEngineService`: engine start/stop, lineage decision and conflict resolution, reconfigure, account and zone events.
- `CloudSyncSwitchService`: takes a phone from the old sync to the new one after a fetch. The first phone writes its zone name into the `switch` record, reads it back, moves its data and marks it done. Other phones download that zone, compare it with the zone inventory, read missing records one by one (50 per fetch) and only then replace their data. A record that cannot be written, or a former family that is not deleted yet, stops the switch. An unfinished claim expires after 7 days. A failure gives the claim back and leaves the phone on the old sync until the next start. The safety copy is written again by every attempt until one has moved the data (`isSwitchCopyKept`).
- `CloudSyncSentService`: sent-changes events, failed saves, acknowledgement.
- `CloudSyncFetchService`: fetched-changes events, did-fetch, restore reconciliation, automation hook.
- `BankOwnershipService` (`bank-ownership.service.ts`): decides which install owns each active bank integration. It reads device heartbeat records (`SyncRecordRepository`) and the install id (`CloudSyncInstallId`), then claims integrations with no owner or whose owner has not synced for 14 days (`BankIntegrationRepository`). `CloudSyncFetchService` runs it after a fetch.

- `SyncDeviceService`: `hasOutdatedDevice` reads the device heartbeat records and tells the app whether another active device has a lower `SYNC_DEVICE_VERSION`.

Dependencies only point downward in that order (`BankOwnershipService` sits beside the others and is only consumed by `CloudSyncFetchService`), so there are no cycles. `*Unlocked` members assume the caller holds the lock.

## Ports

The app provides a layer for each of `CloudSyncTransport`, `CloudSyncStateStore`, `CloudSyncSafetyCopy`, `CloudSyncInstallId`, `CloudSyncDatabaseChanges`, `CloudSyncHost` (atoms, toasts, app state, device name, and `withAsyncSql`, which wraps everything done under the engine lock, in the same fiber, so its SQL runs outside the JS thread) and `SyncAutomationEmbeddingBoost`. Tests provide fakes (`tests/sync-tests/src/harness/cloud/sync-service-harness.ts`).
