import { CategorySourceEnum, TransactionEntryTypeEnum, TransactionTypeEnum } from '@budgie/contracts';

import { isDefined, isEmptyArray } from '@rnw-community/shared';

import { SYNC_UNIT } from '../constant/sync-unit.constant';

import { isSyncDocGone } from './is-sync-doc-gone.util';
import { omitSyncFields } from './omit-sync-fields.util';
import { readSyncLines } from './read-sync-lines.util';

import type { SyncDocType } from '../type/sync-doc.type';

export const resolveExternalTransfer = (doc: SyncDocType, isExternal: (syncId: unknown) => boolean): SyncDocType => {
    const cell = doc[SYNC_UNIT.CORE];
    const core = cell?.[0] ?? {};
    const externalSide = ['fromAccountSyncId', 'toAccountSyncId'].find(field => isExternal(core[field]));
    const kept = readSyncLines(core['entries']).filter(line => !isExternal(line['accountSyncId']));

    if (
        !isDefined(cell) ||
        core['type'] !== TransactionTypeEnum.TRANSFER ||
        !isDefined(externalSide) ||
        isEmptyArray(kept) ||
        isSyncDocGone(doc)
    ) {
        return doc;
    }

    const entries = kept.map(line =>
        line['type'] === TransactionEntryTypeEnum.FEE
            ? line
            : { ...omitSyncFields(line, ['categorySyncId']), categorySource: CategorySourceEnum.USER }
    );

    return {
        ...doc,
        [SYNC_UNIT.CORE]: [
            {
                ...omitSyncFields(core, [externalSide]),
                type: externalSide === 'fromAccountSyncId' ? TransactionTypeEnum.INCOME : TransactionTypeEnum.EXPENSE,
                exchangeRate: 1,
                entries: JSON.stringify(entries)
            },
            cell[1]
        ]
    };
};
