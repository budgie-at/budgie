import { TransactionTypeEnum, YieldKindEnum, convertFromMicroUnits } from '@budgie/contracts';
import { YieldPositionSectionEnum } from '@budgie/market';
import { format } from 'date-fns/format';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { TransactionListRowPositionEnum } from '../../transaction/enum/transaction-list-row-position.enum';
import { getTransactionListRowPosition } from '../../transaction/utils/get-transaction-list-row-position.util';
import { YieldListItemKindEnum } from '../enum/yield-list-item-kind.enum';
import { YieldListSectionEnum } from '../enum/yield-list-section.enum';
import { YieldPayoutDateFormatEnum } from '../enum/yield-payout-date-format.enum';

import { getYieldPayoutEntry } from './get-yield-payout-entry.util';
import { getYieldPayoutPositionId } from './get-yield-payout-position-id.util';

import type { YieldPayoutFoldInterface } from '../interface/yield-payout-fold.interface';
import type { YieldListItemType } from '../type/yield-list-item.type';
import type { TransactionWithRelationsEntityInterface } from '@budgie/contracts';
import type { YieldPositionSummaryInterface } from '@budgie/market';

const DAY_KEY_FORMAT = 'yyyy-MM-dd';
const MONTH_KEY_FORMAT = 'yyyy-MM';

const toSection = (section: YieldListSectionEnum, hasTax = false): YieldListItemType => ({
    kind: YieldListItemKindEnum.SECTION,
    id: `section-${section}`,
    section,
    hasTax
});

const toPayoutAccountId = (transaction: TransactionWithRelationsEntityInterface): number | null =>
    transaction.type === TransactionTypeEnum.EXPENSE ? transaction.fromAccountId : transaction.toAccountId;

const isTax = (transaction: TransactionWithRelationsEntityInterface): boolean => transaction.yieldKind === YieldKindEnum.TAX;

const groupBy = <T>(values: readonly T[], toKey: (value: T) => string): T[][] => {
    const groups = new Map<string, T[]>();

    for (const value of values) {
        const key = toKey(value);

        groups.set(key, [...(groups.get(key) ?? []), value]);
    }

    return [...groups.values()];
};

const foldTaxIntoIncome = (day: readonly TransactionWithRelationsEntityInterface[]): YieldPayoutFoldInterface[] => {
    const taxes = day.filter(isTax);
    const claimed = new Set<number>();

    const folded = day
        .filter(transaction => !isTax(transaction))
        .map((income): YieldPayoutFoldInterface => {
            const tax = taxes.find(candidate => !claimed.has(candidate.id) && toPayoutAccountId(candidate) === toPayoutAccountId(income));

            if (isDefined(tax)) {
                claimed.add(tax.id);
            }

            return { transaction: income, tax: tax ?? null, siblings: [] };
        });

    return [
        ...folded,
        ...taxes.filter(tax => !claimed.has(tax.id)).map((tax): YieldPayoutFoldInterface => ({ transaction: tax, tax: null, siblings: [] }))
    ];
};

const MERGE_THRESHOLD = 2;
const NO_ACCOUNT_IDS: ReadonlySet<number> = new Set();

const toMergeKey = ({ transaction, tax }: YieldPayoutFoldInterface, openableAccountIds: ReadonlySet<number>): string => {
    const positionAccountId = getYieldPayoutPositionId(transaction);

    return isDefined(tax) || isTax(transaction) || !isDefined(positionAccountId) || !openableAccountIds.has(positionAccountId)
        ? `single-${transaction.id}`
        : `${toPayoutAccountId(transaction)}|${transaction.yieldKind}|${positionAccountId}|${transaction.title}`;
};

const mergeRepeatedPayouts = (
    rows: readonly YieldPayoutFoldInterface[],
    openableAccountIds: ReadonlySet<number>
): YieldPayoutFoldInterface[] =>
    groupBy(rows, row => toMergeKey(row, openableAccountIds)).flatMap((group): YieldPayoutFoldInterface[] =>
        group.length < MERGE_THRESHOLD
            ? group
            : [{ transaction: group[0].transaction, tax: null, siblings: group.map(({ transaction }) => transaction) }]
    );

const toRowSources = ({ transaction, siblings }: YieldPayoutFoldInterface): readonly TransactionWithRelationsEntityInterface[] =>
    isNotEmptyArray(siblings) ? siblings : [transaction];

const toRowAmounts = (row: YieldPayoutFoldInterface, isNative: boolean): (number | null)[] =>
    toRowSources(row).map(source => {
        const entry = getYieldPayoutEntry(source);

        if (!isDefined(entry)) {
            return 0;
        }

        return isNative ? entry.amount : entry.baseAmount;
    });

const toRowLastDate = ({ transaction, siblings }: YieldPayoutFoldInterface): number =>
    Math.max(transaction.operatedAt.getTime(), ...siblings.map(sibling => sibling.operatedAt.getTime()));

const toMonthTotal = (rows: readonly YieldPayoutFoldInterface[], isNative: boolean): number | null => {
    const amounts = rows.filter(({ transaction }) => !isTax(transaction)).flatMap(row => toRowAmounts(row, isNative));

    return amounts.every(isDefined) ? Math.abs(convertFromMicroUnits(amounts.reduce((total, amount) => total + amount, 0))) : null;
};

const toPayoutItem = (
    { transaction, tax, siblings }: YieldPayoutFoldInterface,
    isUnassigned: boolean,
    position: TransactionListRowPositionEnum,
    dateFormat: YieldPayoutDateFormatEnum
): YieldListItemType => ({
    kind: YieldListItemKindEnum.PAYOUT,
    id: `payout-${transaction.id}`,
    transaction,
    tax,
    siblings,
    isUnassigned,
    dateFormat,
    position
});

const toPayouts = (
    payouts: readonly TransactionWithRelationsEntityInterface[],
    isUnassigned: boolean,
    openableAccountIds: ReadonlySet<number>,
    isNative = false
): YieldListItemType[] => {
    const months = groupBy(
        groupBy(payouts, transaction => format(transaction.operatedAt, DAY_KEY_FORMAT)).flatMap(foldTaxIntoIncome),
        ({ transaction }) => format(transaction.operatedAt, MONTH_KEY_FORMAT)
    ).map(rows =>
        mergeRepeatedPayouts(rows, openableAccountIds).sort(
            (left, right) => toRowLastDate(right) - toRowLastDate(left) || left.transaction.title.localeCompare(right.transaction.title)
        )
    );

    if (months.every(rows => rows.length <= 1)) {
        const rows = months.flat();

        return rows.map((row, index) =>
            toPayoutItem(row, isUnassigned, getTransactionListRowPosition(index, rows.length), YieldPayoutDateFormatEnum.DAY_MONTH_YEAR)
        );
    }

    return months.flatMap((merged): YieldListItemType[] => {
        const first = merged[0].transaction;
        const header: YieldListItemType = {
            kind: YieldListItemKindEnum.MONTH,
            id: `month-${format(first.operatedAt, MONTH_KEY_FORMAT)}-${isUnassigned}`,
            month: first.operatedAt,
            total: merged.length === 1 ? null : toMonthTotal(merged, isNative)
        };

        return [
            header,
            ...merged.map((row, index) =>
                toPayoutItem(row, isUnassigned, getTransactionListRowPosition(index, merged.length), YieldPayoutDateFormatEnum.DAY_MONTH)
            )
        ];
    });
};

const toPositions = (positions: readonly YieldPositionSummaryInterface[], rangeCaption: string): YieldListItemType[] =>
    positions.map((position, index) => ({
        kind: YieldListItemKindEnum.POSITION,
        id: `position-${position.accountId}`,
        position,
        rangeCaption,
        rowPosition: getTransactionListRowPosition(index, positions.length)
    }));

export const buildYieldPayoutItems = (
    payouts: readonly TransactionWithRelationsEntityInterface[],
    openableAccountIds: ReadonlySet<number>,
    isNative = false
): YieldListItemType[] =>
    isNotEmptyArray(payouts)
        ? [toSection(YieldListSectionEnum.PAYOUTS, payouts.some(isTax)), ...toPayouts(payouts, false, openableAccountIds, isNative)]
        : [];

export const buildYieldListItems = (
    positions: readonly YieldPositionSummaryInterface[],
    payouts: readonly TransactionWithRelationsEntityInterface[],
    rangeCaption: string,
    unassigned: readonly TransactionWithRelationsEntityInterface[] | null
): YieldListItemType[] => {
    const positionAccountIds = new Set(positions.map(({ accountId }) => accountId));

    if (!isDefined(unassigned)) {
        return buildYieldPayoutItems(payouts, positionAccountIds);
    }

    const active = positions.filter(position => position.section === YieldPositionSectionEnum.ACTIVE);
    const closed = positions.filter(position => position.section === YieldPositionSectionEnum.CLOSED);
    const unassignedIds = new Set(unassigned.map(({ id }) => id));
    const assigned = payouts.filter(({ id }) => !unassignedIds.has(id));

    return [
        ...(isNotEmptyArray(active) ? [toSection(YieldListSectionEnum.ACTIVE), ...toPositions(active, rangeCaption)] : []),
        ...(isNotEmptyArray(closed) ? [toSection(YieldListSectionEnum.CLOSED), ...toPositions(closed, rangeCaption)] : []),
        ...(isNotEmptyArray(unassigned)
            ? [toSection(YieldListSectionEnum.UNASSIGNED), ...toPayouts(unassigned, true, NO_ACCOUNT_IDS)]
            : []),
        ...buildYieldPayoutItems(assigned, positionAccountIds)
    ];
};
