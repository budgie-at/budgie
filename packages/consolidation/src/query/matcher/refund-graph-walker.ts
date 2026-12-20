import { isNotEmptyArray } from '@rnw-community/shared';

import type { RefundMatchContextInterface } from '../interface/refund-match-context.interface';

class RefundGraphWalker {
    walk(context: RefundMatchContextInterface, seedRefundIds: readonly number[], visit: (refundTransactionId: number) => boolean): void {
        const pendingIds = seedRefundIds.filter(visit);
        const expandedExpenseIds = new Set<number>();

        while (isNotEmptyArray(pendingIds)) {
            for (const { expenseTransactionId } of context.refundEdgeListById.get(pendingIds.pop() ?? 0) ?? []) {
                if (!expandedExpenseIds.has(expenseTransactionId)) {
                    expandedExpenseIds.add(expenseTransactionId);
                    pendingIds.push(
                        ...(context.expenseEdgeLists.get(expenseTransactionId) ?? [])
                            .map(expenseEdge => expenseEdge.refundTransactionId)
                            .filter(visit)
                    );
                }
            }
        }
    }
}

export const refundGraphWalker = new RefundGraphWalker();
