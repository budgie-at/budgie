import { isPositiveNumber } from '@rnw-community/shared';

import { TransactionListRowPositionEnum } from '../../transaction/enum/transaction-list-row-position.enum';
import { YieldListItemKindEnum } from '../enum/yield-list-item-kind.enum';

import type { YieldListItemType } from '../type/yield-list-item.type';

const UNASSIGNED_PREVIEW = 3;

export const collapseYieldUnassignedItems = (items: readonly YieldListItemType[], isExpanded: boolean): readonly YieldListItemType[] => {
    const rowIndices = items.flatMap((item, index) => (item.kind === YieldListItemKindEnum.PAYOUT && item.isUnassigned ? [index] : []));
    const hiddenCount = rowIndices.length - UNASSIGNED_PREVIEW;

    if (isExpanded || !isPositiveNumber(hiddenCount)) {
        return items;
    }

    const cutIndex = rowIndices[UNASSIGNED_PREVIEW - 1] + 1;
    const isMonthCut = items[cutIndex].kind === YieldListItemKindEnum.PAYOUT;

    return [
        ...items.slice(0, cutIndex),
        {
            kind: YieldListItemKindEnum.MORE,
            id: 'more-unassigned',
            count: hiddenCount,
            position: isMonthCut ? TransactionListRowPositionEnum.LAST : TransactionListRowPositionEnum.SINGLE
        },
        ...items.slice(rowIndices[rowIndices.length - 1] + 1)
    ];
};
