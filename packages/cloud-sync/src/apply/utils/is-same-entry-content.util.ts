import * as Equal from 'effect/Equal';

import { isDefined } from '@rnw-community/shared';

import type { SyncCellType } from '../type/sync-cell.type';

const IGNORED_PROPERTIES = new Set([
    'syncId',
    'createdAt',
    'updatedAt',
    'originalTransactionId',
    'baseInstrumentId',
    'baseExchangeRate',
    'baseAmount'
]);

export const isSameEntryContent = (
    left: readonly Readonly<Record<string, SyncCellType>>[],
    right: readonly Readonly<Record<string, SyncCellType>>[],
    isCompared: (property: string) => boolean = () => true
): boolean => {
    const [leftContent, rightContent] = [left, right].map(rows =>
        rows
            .map(cells =>
                JSON.stringify(
                    Object.entries(cells)
                        .filter(([property, cell]) => isDefined(cell) && !IGNORED_PROPERTIES.has(property) && isCompared(property))
                        .sort(([first], [second]) => first.localeCompare(second))
                )
            )
            .sort()
    );

    return Equal.equals(leftContent, rightContent);
};
