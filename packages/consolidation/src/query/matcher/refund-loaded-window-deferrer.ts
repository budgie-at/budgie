import { REFUND_TIME_WINDOW_SECONDS } from '@budgie/contracts';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import type { RefundMatchContextInterface } from '../interface/refund-match-context.interface';

class RefundLoadedWindowDeferrer {
    defer(context: RefundMatchContextInterface): void {
        const { window } = context;

        if (isDefined(window)) {
            this.markUnsafe(
                context,
                context.autoRefundEdgeLists
                    .filter(
                        edges =>
                            edges[0].refundOperatedAt - REFUND_TIME_WINDOW_SECONDS < window.loadedFrom ||
                            edges.some(edge => edge.expenseOperatedAt + REFUND_TIME_WINDOW_SECONDS > window.loadedTo)
                    )
                    .map(edges => edges[0].refundTransactionId)
            );
        }
    }

    private enqueueUnsafeRefund(context: RefundMatchContextInterface, pendingIds: number[], refundTransactionId: number): void {
        if (context.ledger.markUnsafe(refundTransactionId)) {
            pendingIds.push(refundTransactionId);
        }
    }

    private markUnsafe(context: RefundMatchContextInterface, refundTransactionIds: readonly number[]): void {
        const pendingIds: number[] = [];
        const expandedExpenseIds = new Set<number>();

        for (const refundId of refundTransactionIds) {
            this.enqueueUnsafeRefund(context, pendingIds, refundId);
        }

        while (isNotEmptyArray(pendingIds)) {
            for (const edge of context.refundEdgeListById.get(pendingIds.pop() ?? 0) ?? []) {
                if (!expandedExpenseIds.has(edge.expenseTransactionId)) {
                    expandedExpenseIds.add(edge.expenseTransactionId);

                    for (const expenseEdge of context.expenseEdgeLists.get(edge.expenseTransactionId) ?? []) {
                        this.enqueueUnsafeRefund(context, pendingIds, expenseEdge.refundTransactionId);
                    }
                }
            }
        }
    }
}

export const refundLoadedWindowDeferrer = new RefundLoadedWindowDeferrer();
