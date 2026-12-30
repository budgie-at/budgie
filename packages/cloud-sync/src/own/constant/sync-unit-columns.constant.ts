import { SyncRecordTypeEnum } from '@budgie/contracts';

import { isNotEmptyString } from '@rnw-community/shared';

import { getSyncColumnName } from '../../apply/utils/get-sync-column-name.util';
import { SYNC_RECORD_DEFINITIONS } from '../../mapping/constant/sync-record-definitions.constant';

import { SYNC_RECORD_ORDER } from './sync-record-order.constant';
import { SYNC_UNIT_BY_FIELD } from './sync-unit-by-field.constant';
import { SYNC_UNIT } from './sync-unit.constant';

const listUnitColumns = (recordType: SyncRecordTypeEnum): ReadonlyMap<string, readonly string[]> => {
    const { parent, children } = SYNC_RECORD_DEFINITIONS[recordType];
    const columnsByUnit = new Map<string, readonly string[]>();
    const columns: readonly (readonly [string, string])[] = [
        ...parent.columns.map(({ field, property }) => [field, getSyncColumnName(parent, property)] as const),
        ...children.map(({ field, descriptor }) => [field, descriptor.tableName] as const)
    ];

    for (const [field, column] of columns) {
        const unit = SYNC_UNIT_BY_FIELD[recordType][field] ?? field;

        if (isNotEmptyString(unit)) {
            columnsByUnit.set(unit, [...(columnsByUnit.get(unit) ?? []), column]);
        }
    }

    return columnsByUnit;
};

export const SYNC_UNIT_COLUMNS: Readonly<Record<string, ReadonlyMap<string, readonly string[]>>> = {
    ...Object.fromEntries(SYNC_RECORD_ORDER.map(recordType => [recordType, listUnitColumns(recordType)])),
    [SyncRecordTypeEnum.TRANSACTION]: new Map([
        ...listUnitColumns(SyncRecordTypeEnum.TRANSACTION),
        [SYNC_UNIT.CATEGORY, ['transaction_entries']]
    ])
};
