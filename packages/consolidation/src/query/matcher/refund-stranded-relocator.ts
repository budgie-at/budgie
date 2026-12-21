import { isDefined } from '@rnw-community/shared';

import { refundEdgeMetrics } from './refund-edge-metrics';

import type { RefundEdgeRowInterface } from '../interface/refund-edge-row.interface';
import type { RefundMatchContextInterface } from '../interface/refund-match-context.interface';

class RefundStrandedRelocator {
    assignStranded(context: RefundMatchContextInterface): void {
        for (const edges of context.autoRefundEdgeLists) {
            const [{ refundTransactionId }] = edges;

            if (!context.ledger.isUnsafe(refundTransactionId) && !context.ledger.isAssigned(refundTransactionId)) {
                edges.some(edge => this.assignByRelocatingHolder(context, edge));
            }
        }
    }

    private assignByRelocatingHolder(context: RefundMatchContextInterface, edge: RefundEdgeRowInterface): boolean {
        const { ledger } = context;
        const holders = ledger.assignments.filter(
            holder =>
                holder.expenseTransactionId === edge.expenseTransactionId &&
                holder.confidenceBucket === edge.confidenceBucket &&
                this.isRelocatable(holder)
        );

        return holders.some(holder => {
            ledger.release(holder);

            const alternative = (context.refundEdgeListById.get(holder.refundTransactionId) ?? []).find(
                candidate =>
                    candidate.expenseTransactionId !== holder.expenseTransactionId &&
                    candidate.confidenceBucket === holder.confidenceBucket &&
                    candidate.expenseAutoNormTitle === holder.expenseAutoNormTitle &&
                    this.isRelocatable(candidate) &&
                    ledger.canAssign(candidate)
            );

            if (isDefined(alternative)) {
                ledger.assign(alternative);

                if (ledger.canAssign(edge)) {
                    ledger.assign(edge);

                    return true;
                }

                ledger.release(alternative);
            }

            ledger.assign(holder);

            return false;
        });
    }

    private isRelocatable(edge: RefundEdgeRowInterface): boolean {
        return !refundEdgeMetrics.isFeeBucket(edge) && !refundEdgeMetrics.isOriginalAmountReversal(edge);
    }
}

export const refundStrandedRelocator = new RefundStrandedRelocator();
