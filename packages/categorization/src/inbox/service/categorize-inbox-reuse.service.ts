import { isDefined } from '@rnw-community/shared';

import type { CategorizeInboxClusterInterface } from '../interface/categorize-inbox-cluster.interface';
import type { CategorizeInboxRowInterface } from '../interface/categorize-inbox-row.interface';
import type { LabelEvidenceRowInterface } from '../interface/label-evidence-row.interface';

class CategorizeInboxReuseService {
    reuseRows(previous: CategorizeInboxRowInterface[], next: CategorizeInboxRowInterface[]): CategorizeInboxRowInterface[] {
        const previousById = new Map(previous.map(row => [row.transactionId, row]));
        const rows = next.map((row, index) => {
            const previousRow =
                previous.at(index)?.transactionId === row.transactionId ? previous[index] : previousById.get(row.transactionId);

            return isDefined(previousRow) && this.isIdenticalRow(previousRow, row) ? previousRow : row;
        });

        return this.hasSameItems(previous, rows) ? previous : rows;
    }

    reuseEvidence = (previous: LabelEvidenceRowInterface[], next: LabelEvidenceRowInterface[]): LabelEvidenceRowInterface[] =>
        previous.length === next.length && previous.every((row, index) => this.isIdenticalEvidence(row, next[index])) ? previous : next;

    rebuildClusters(
        previousClusters: CategorizeInboxClusterInterface[],
        clusterGroups: ReadonlyMap<string, CategorizeInboxRowInterface[]>,
        buildCluster: (key: string, rows: CategorizeInboxRowInterface[]) => CategorizeInboxClusterInterface,
        compareClusters: (left: CategorizeInboxClusterInterface, right: CategorizeInboxClusterInterface) => number
    ): CategorizeInboxClusterInterface[] {
        const reusableClusters = previousClusters.filter(cluster => this.hasSameItems(cluster.rows, clusterGroups.get(cluster.key) ?? []));
        const reusableKeys = new Set(reusableClusters.map(cluster => cluster.key));
        const orderByKey = new Map([...clusterGroups.keys()].map((key, index) => [key, index]));
        const compare = (left: CategorizeInboxClusterInterface, right: CategorizeInboxClusterInterface) =>
            compareClusters(left, right) || (orderByKey.get(left.key) ?? 0) - (orderByKey.get(right.key) ?? 0);
        const builtClusters = [...clusterGroups]
            .filter(([key]) => !reusableKeys.has(key))
            .map(([key, rows]) => buildCluster(key, rows))
            .sort(compare);

        return this.mergeSorted(reusableClusters, builtClusters, compare);
    }

    private mergeSorted<T>(sorted: readonly T[], added: readonly T[], compare: (left: T, right: T) => number): T[] {
        const merged: T[] = [];
        let start = 0;

        for (const item of added) {
            let low = start;
            let high = sorted.length;

            while (low < high) {
                const middle = Math.floor((low + high) / 2);

                if (compare(sorted[middle], item) <= 0) {
                    low = middle + 1;
                } else {
                    high = middle;
                }
            }

            for (; start < low; start += 1) {
                merged.push(sorted[start]);
            }

            merged.push(item);
        }

        return merged.concat(sorted.slice(start));
    }

    private hasSameItems<T>(left: readonly T[], right: readonly T[]): boolean {
        return left.length === right.length && left.every((item, index) => item === right[index]);
    }

    private isIdenticalRow(left: CategorizeInboxRowInterface, right: CategorizeInboxRowInterface): boolean {
        return (
            left.type === right.type &&
            left.title === right.title &&
            left.operatedAt.getTime() === right.operatedAt.getTime() &&
            left.amount === right.amount &&
            left.baseAmount === right.baseAmount &&
            left.baseInstrumentId === right.baseInstrumentId &&
            left.instrumentSymbol === right.instrumentSymbol &&
            left.mccCategoryId === right.mccCategoryId &&
            left.categoryId === right.categoryId &&
            left.mcc === right.mcc &&
            left.toIban === right.toIban &&
            this.hasSameItems(left.tagIds, right.tagIds)
        );
    }

    private isIdenticalEvidence(left: LabelEvidenceRowInterface, right: LabelEvidenceRowInterface): boolean {
        return (
            left.title === right.title &&
            left.type === right.type &&
            left.mccCategoryId === right.mccCategoryId &&
            left.labelId === right.labelId &&
            left.count === right.count
        );
    }
}

export const categorizeInboxReuseService = new CategorizeInboxReuseService();
