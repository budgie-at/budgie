import { YieldPositionSectionEnum } from '@budgie/market';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { getTransactionListRowPosition } from '../../transaction/utils/get-transaction-list-row-position.util';
import { YieldListItemKindEnum } from '../enum/yield-list-item-kind.enum';
import { YieldListSectionEnum } from '../enum/yield-list-section.enum';

import { isYieldPayoutMode } from './is-yield-payout-mode.util';

import type { YieldListItemType } from '../type/yield-list-item.type';
import type { TransactionWithRelationsEntityInterface } from '@budgie/contracts';
import type { YieldPositionSummaryInterface, YieldQueryKeyInterface } from '@budgie/market';

const toSection = (section: YieldListSectionEnum, count: number): YieldListItemType => ({
    kind: YieldListItemKindEnum.SECTION,
    id: `section-${section}`,
    section,
    count
});

const toPayouts = (
    payouts: readonly TransactionWithRelationsEntityInterface[],
    isUnassigned: boolean,
    accountId: number | null
): YieldListItemType[] => {
    const isUniformMemo = isDefined(accountId) && new Set(payouts.map(transaction => transaction.title)).size === 1;

    return payouts.map((transaction, index) => ({
        kind: YieldListItemKindEnum.PAYOUT,
        id: `payout-${transaction.id}`,
        transaction,
        isUnassigned,
        rowPosition: getTransactionListRowPosition(index, payouts.length),
        accountId,
        memo: isUniformMemo ? null : transaction.title
    }));
};

const toPositions = (positions: readonly YieldPositionSummaryInterface[], rangeCaption: string): YieldListItemType[] =>
    positions.map((position, index) => ({
        kind: YieldListItemKindEnum.POSITION,
        id: `position-${position.accountId}`,
        position,
        rangeCaption,
        rowPosition: getTransactionListRowPosition(index, positions.length)
    }));

export const buildYieldListItems = (
    positions: readonly YieldPositionSummaryInterface[],
    payouts: readonly TransactionWithRelationsEntityInterface[],
    rangeCaption: string,
    key: Pick<YieldQueryKeyInterface, 'positionAccountId' | 'instrumentId' | 'group'>
): YieldListItemType[] => {
    if (isYieldPayoutMode(key)) {
        return isNotEmptyArray(payouts)
            ? [toSection(YieldListSectionEnum.PAYOUTS, payouts.length), ...toPayouts(payouts, false, key.positionAccountId)]
            : [];
    }

    const active = positions.filter(position => position.section === YieldPositionSectionEnum.ACTIVE);
    const closed = positions.filter(position => position.section === YieldPositionSectionEnum.CLOSED);

    return [
        ...(isNotEmptyArray(active) ? [toSection(YieldListSectionEnum.ACTIVE, active.length), ...toPositions(active, rangeCaption)] : []),
        ...(isNotEmptyArray(closed) ? [toSection(YieldListSectionEnum.CLOSED, closed.length), ...toPositions(closed, rangeCaption)] : []),
        ...(isNotEmptyArray(payouts) ? [toSection(YieldListSectionEnum.UNASSIGNED, payouts.length), ...toPayouts(payouts, true, null)] : [])
    ];
};
