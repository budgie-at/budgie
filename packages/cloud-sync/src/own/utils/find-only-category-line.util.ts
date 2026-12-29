import { TransactionEntryKindEnum, TransactionEntryTypeEnum } from '@budgie/contracts';

import type { EncodedSyncFieldsType } from '../../mapping/type/encoded-sync-fields.type';

export const findOnlyCategoryLine = (lines: readonly EncodedSyncFieldsType[]): EncodedSyncFieldsType | null => {
    const categorizable = lines.filter(
        line => line['type'] !== TransactionEntryTypeEnum.FEE && line['kind'] === TransactionEntryKindEnum.PRIMARY
    );

    return categorizable.length === 1 ? categorizable[0] : null;
};
