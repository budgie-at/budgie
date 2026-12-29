import { listClearedSyncFields } from '@budgie/cloud-sync';
import { SyncRecordTypeEnum } from '@budgie/contracts';
import * as Schema from 'effect/Schema';

import { isDefined, isRecord } from '@rnw-community/shared';

import type { FakeCloudDeliveryOptionsInterface } from './fake-cloud-delivery-options.interface';
import type { SyncApplyBatchInterface, SyncIncomingDeletionInterface, SyncIncomingRecordInterface } from '@budgie/cloud-sync';

interface StoredChangeInterface {
    readonly version: number;
    readonly zone: string;
    readonly recordName: string;
    readonly record: unknown;
    readonly recordType: string;
}

const SHUFFLE_MULTIPLIER = 7919;

const EnvelopeSchema = Schema.Struct({
    zone: Schema.String,
    recordName: Schema.String,
    recordType: Schema.String,
    encryptedFields: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown))
});
const decodeEnvelope = Schema.decodeUnknownSync(EnvelopeSchema);
const isSyncRecordType = Schema.is(Schema.Enum(SyncRecordTypeEnum));
const cloneJson = (value: unknown): unknown => structuredClone(value);

export class FakeCloudTransport {
    isStrict = false;

    private readonly changes = new Map<string, StoredChangeInterface>();
    private readonly cursors = new Map<string, number>();
    private readonly zoneAccess = new Map<string, Set<string>>();
    private readonly lostZones = new Map<string, Set<string>>();
    private version = 0;

    upload(records: readonly unknown[]): readonly string[] {
        return records.map(record => {
            const envelope = cloneJson(record);
            const { zone, recordName, recordType: sentType, encryptedFields = {} } = decodeEnvelope(envelope);
            const recordType = this.typeOf(zone, recordName) ?? sentType;

            if (recordType === 'Transaction' && 'privateOwnerName' in encryptedFields) {
                throw new Error(`Transaction ${recordName} has no field privateOwnerName`);
            }

            this.version += 1;
            this.changes.set(`${zone}|${recordName}`, {
                version: this.version,
                zone,
                recordName,
                recordType,
                record: isRecord(envelope)
                    ? {
                          ...envelope,
                          recordType,
                          encryptedFields: { ...encryptedFields, ...this.keptFields(zone, recordName, recordType, encryptedFields) }
                      }
                    : envelope
            });

            return this.systemFieldsFor(this.version);
        });
    }

    omitField(zone: string, recordName: string, field: string): void {
        const change = this.changes.get(`${zone}|${recordName}`);

        if (change === undefined) {
            return;
        }

        const record: unknown = JSON.parse(JSON.stringify(change.record), (key: string, value: unknown) =>
            key === field ? undefined : value
        );

        this.version += 1;
        this.changes.set(`${zone}|${recordName}`, { ...change, version: this.version, record });
    }

    remove(sentType: string, zone: string, recordName: string): void {
        const recordType = this.typeOf(zone, recordName) ?? sentType;

        this.version += 1;
        this.changes.set(`${zone}|${recordName}`, { version: this.version, zone, recordName, recordType, record: null });
    }

    inventory(zone: string): ReadonlySet<string> {
        return new Set(
            [...this.changes.values()].filter(change => change.zone === zone && change.record !== null).map(({ recordName }) => recordName)
        );
    }

    shareZone(zone: string, accountIds: readonly string[]): void {
        this.zoneAccess.set(zone, new Set(accountIds));
    }

    acceptShare(zone: string, accountId: string): void {
        this.zoneAccess.set(zone, new Set([...(this.zoneAccess.get(zone) ?? []), accountId]));
    }

    revokeShare(zone: string, accountId: string): void {
        this.zoneAccess.get(zone)?.delete(accountId);
        this.lostZones.set(accountId, new Set([...(this.lostZones.get(accountId) ?? []), zone]));
    }

    deleteZone(zone: string): void {
        for (const change of [...this.changes.values()].filter(candidate => candidate.zone === zone && candidate.record !== null)) {
            this.remove(change.recordType, zone, change.recordName);
        }

        for (const accountId of this.zoneAccess.get(zone) ?? []) {
            this.revokeShare(zone, accountId);
        }
    }

    takeLostZones(accountId: string): readonly string[] {
        const lost = [...(this.lostZones.get(accountId) ?? [])];

        this.lostZones.delete(accountId);

        return lost;
    }

    systemFieldsFor(version: number): string {
        return btoa(`bplist00system-fields-${version}`);
    }

    latestSystemFields(zone: string, recordName: string): string | null {
        const change = this.changes.get(`${zone}|${recordName}`);

        return change === undefined ? null : this.systemFieldsFor(change.version);
    }

    findStale(zone: string, recordName: string, systemFields: string | null): SyncIncomingRecordInterface | null {
        const change = this.changes.get(`${zone}|${recordName}`);

        return !this.isStrict || change === undefined || change.record === null || systemFields === this.systemFieldsFor(change.version)
            ? null
            : { record: cloneJson(change.record), systemFields: this.systemFieldsFor(change.version) };
    }

    isGone(zone: string, recordName: string, systemFields: string | null): boolean {
        return this.isStrict && systemFields !== null && this.changes.get(`${zone}|${recordName}`)?.record === null;
    }

    pull(deviceId: string, options: FakeCloudDeliveryOptionsInterface = {}): readonly SyncApplyBatchInterface[] {
        const cursor = this.cursors.get(deviceId) ?? 0;
        const pending = [...this.changes.values()]
            .filter(change => change.version > cursor && this.isVisible(change.zone, options.accountId))
            .sort((left, right) => left.version - right.version);
        const ordered = this.reorder(pending, options.order ?? 'upload');
        const chunkSize = options.chunkSize ?? Math.max(ordered.length, 1);
        const batches: SyncApplyBatchInterface[] = [];

        for (let offset = 0; offset < ordered.length; offset += chunkSize) {
            batches.push(this.toBatch(ordered.slice(offset, offset + chunkSize)));
        }

        this.cursors.set(deviceId, this.version);

        return options.isDuplicated === true ? [...batches, ...batches] : batches;
    }

    private typeOf(zone: string, recordName: string): string | null {
        const change = this.changes.get(`${zone}|${recordName}`);

        return change === undefined || change.record === null ? null : change.recordType;
    }

    private keptFields(
        zone: string,
        recordName: string,
        recordType: string,
        sentFields: Readonly<Record<string, unknown>>
    ): Readonly<Record<string, unknown>> {
        const stored = this.changes.get(`${zone}|${recordName}`)?.record;

        if (!isDefined(stored) || !isSyncRecordType(recordType)) {
            return {};
        }

        const cleared = listClearedSyncFields({ recordType, encryptedFields: sentFields });

        return Object.fromEntries(
            Object.entries(decodeEnvelope(stored).encryptedFields ?? {}).filter(
                ([field]) => !(field in sentFields) && !cleared.includes(field)
            )
        );
    }

    private isVisible(zone: string, accountId: string | undefined): boolean {
        const access = this.zoneAccess.get(zone);

        return access === undefined || accountId === undefined || access.has(accountId);
    }

    private reorder(changes: readonly StoredChangeInterface[], order: 'upload' | 'reverse' | 'shuffled'): readonly StoredChangeInterface[] {
        if (order === 'reverse') {
            return [...changes].reverse();
        }

        if (order === 'shuffled') {
            return [...changes].sort(
                (left, right) => ((left.version * SHUFFLE_MULTIPLIER) % 101) - ((right.version * SHUFFLE_MULTIPLIER) % 101)
            );
        }

        return changes;
    }

    private toBatch(changes: readonly StoredChangeInterface[]): SyncApplyBatchInterface {
        const records: SyncIncomingRecordInterface[] = changes
            .filter(({ record }) => record !== null)
            .map(change => ({ record: cloneJson(change.record), systemFields: this.systemFieldsFor(change.version) }));
        const deletions: SyncIncomingDeletionInterface[] = changes
            .filter(({ record }) => record === null)
            .map(({ recordType, recordName, zone }) => ({ recordType, recordName, zone }));

        return { records, deletions };
    }
}
