import { isDefined } from '@rnw-community/shared';

import { SyncReferenceKindEnum } from '../../mapping/enum/sync-reference-kind.enum';
import { deriveTransactionLinkId } from '../../mapping/utils/derive-transaction-link-id.util';

import type { SyncRowReferenceInterface } from '../../mapping/interface/sync-row-reference.interface';
import type { SyncApplyItemInterface } from '../interface/sync-apply-item.interface';
import type { SyncHeldItemInterface } from '../interface/sync-held-item.interface';

export class SyncHeldQueue {
    private readonly held = new Map<string, SyncHeldItemInterface>();
    private readonly heldByMissingKey = new Map<string, Set<string>>();
    private readonly naturalKeyHeld = new Set<string>();
    private readonly heldByLinkId = new Map<string, Set<string>>();
    private readonly heldByRecordName = new Map<string, Set<string>>();

    get values(): IterableIterator<SyncHeldItemInterface> {
        return this.held.values();
    }

    set(item: SyncApplyItemInterface, missing: SyncRowReferenceInterface): void {
        const key = SyncHeldQueue.keyOf(item);

        this.deleteByKey(key);
        this.held.set(key, { item, missing });

        if (missing.kind === SyncReferenceKindEnum.NATURAL_KEY) {
            this.naturalKeyHeld.add(key);
        } else {
            SyncHeldQueue.addIndex(this.heldByMissingKey, missing.key, key);
        }

        if (isDefined(item.decoded.linkId)) {
            SyncHeldQueue.addIndex(this.heldByLinkId, item.decoded.linkId, key);
        }

        SyncHeldQueue.addIndex(this.heldByRecordName, item.decoded.recordName, key);
    }

    delete(item: SyncApplyItemInterface): void {
        this.deleteByKey(SyncHeldQueue.keyOf(item));
    }

    findWaitingFor(names: readonly string[]): readonly string[] {
        return names.flatMap(name =>
            [...(this.heldByMissingKey.get(name) ?? [])].map(key => this.held.get(key)?.item.decoded.recordName).filter(isDefined)
        );
    }

    findMerge(name: string): readonly SyncApplyItemInterface[] {
        return [...(this.heldByRecordName.get(name) ?? []), ...(this.heldByLinkId.get(name) ?? [])]
            .map(key => this.held.get(key))
            .filter(isDefined)
            .filter(({ missing }) => missing.tableName === 'transactions')
            .map(({ item }) => item);
    }

    pullSeparable(): { readonly sources: SyncApplyItemInterface[]; readonly mergeNames: ReadonlySet<string> } {
        const entries = [...this.held];
        const keysOf = (property: string) => entries.filter(([, { missing }]) => missing.column === property);

        return {
            mergeNames: new Set(
                keysOf('originalTransactionId').flatMap(([, { item }]) => [
                    item.decoded.recordName,
                    deriveTransactionLinkId(item.decoded.recordName)
                ])
            ),
            sources: this.pullKeys(keysOf('consolidationParentTransactionId').map(([key]) => key))
        };
    }

    pullWokenFromArrivals(arrivals: ReadonlySet<string>): {
        readonly woken: SyncApplyItemInterface[];
        readonly knownKeys: ReadonlySet<string>;
    } {
        const candidateKeys = new Set<string>(this.naturalKeyHeld);

        for (const arrival of arrivals) {
            for (const index of [this.heldByMissingKey, this.heldByLinkId, this.heldByRecordName]) {
                for (const key of index.get(arrival) ?? []) {
                    candidateKeys.add(key);
                }
            }
        }

        const woken = this.pullKeys(candidateKeys);
        const knownKeys = new Set<string>([...this.held.keys(), ...woken.map(item => SyncHeldQueue.keyOf(item))]);

        return { woken, knownKeys };
    }

    pullWokenForLinks(entering: readonly SyncApplyItemInterface[]): SyncApplyItemInterface[] {
        const linkIds = new Set(entering.map(({ decoded }) => decoded.linkId).filter(isDefined));

        return this.pullKeys([...linkIds].flatMap(linkId => [...(this.heldByLinkId.get(linkId) ?? [])]));
    }

    private deleteByKey(key: string): void {
        const existing = this.held.get(key);

        if (!isDefined(existing)) {
            return;
        }

        this.held.delete(key);

        if (existing.missing.kind === SyncReferenceKindEnum.NATURAL_KEY) {
            this.naturalKeyHeld.delete(key);
        } else {
            SyncHeldQueue.deleteIndex(this.heldByMissingKey, existing.missing.key, key);
        }

        if (isDefined(existing.item.decoded.linkId)) {
            SyncHeldQueue.deleteIndex(this.heldByLinkId, existing.item.decoded.linkId, key);
        }

        SyncHeldQueue.deleteIndex(this.heldByRecordName, existing.item.decoded.recordName, key);
    }

    private pullKeys(keys: Iterable<string>): SyncApplyItemInterface[] {
        const pulled: SyncApplyItemInterface[] = [];

        for (const key of keys) {
            const entry = this.held.get(key);

            if (isDefined(entry)) {
                this.deleteByKey(key);
                pulled.push(entry.item);
            }
        }

        return pulled;
    }

    private static keyOf(item: SyncApplyItemInterface): string {
        return `${item.decoded.zone}|${item.decoded.recordName}`;
    }

    private static addIndex(index: Map<string, Set<string>>, indexKey: string, key: string): void {
        const bucket = index.get(indexKey);

        if (isDefined(bucket)) {
            bucket.add(key);
        } else {
            index.set(indexKey, new Set([key]));
        }
    }

    private static deleteIndex(index: Map<string, Set<string>>, indexKey: string, key: string): void {
        const bucket = index.get(indexKey);

        if (isDefined(bucket)) {
            bucket.delete(key);

            if (bucket.size === 0) {
                index.delete(indexKey);
            }
        }
    }
}
