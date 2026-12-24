import type { SyncRecordDefinitionInterface } from '../../mapping/interface/sync-record-definition.interface';
import type { SyncAggregateRecordType } from '../../mapping/type/sync-aggregate-record-type.type';
import type { SyncRowInputType } from '../../mapping/type/sync-row-input.type';

export interface SyncLoadedAggregateInterface {
    readonly recordType: SyncAggregateRecordType;
    readonly definition: SyncRecordDefinitionInterface;
    readonly parent: SyncRowInputType;
    readonly children: Readonly<Record<string, readonly SyncRowInputType[]>>;
}
