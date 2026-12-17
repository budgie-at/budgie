import { isDefined } from '@rnw-community/shared';

import { refundEdgeMetrics } from './refund-edge-metrics';

import type { RefundEdgeRowInterface } from '../interface/refund-edge-row.interface';
import type { RefundMatchContextInterface } from '../interface/refund-match-context.interface';

class RefundForcedAssigner {
    commit(
        context: RefundMatchContextInterface,
        resolvedBestEdges: readonly RefundEdgeRowInterface[],
        bestAmbiguousEdgeByExpenseId: ReadonlyMap<number, RefundEdgeRowInterface>
    ): void {
        const getDisplaced = (edge: RefundEdgeRowInterface): RefundEdgeRowInterface | null => {
            const bestAmbiguous = bestAmbiguousEdgeByExpenseId.get(edge.expenseTransactionId);

            return isDefined(bestAmbiguous) && refundEdgeMetrics.compareExpenseRank(bestAmbiguous, edge) < 0 ? bestAmbiguous : null;
        };

        for (const isRescue of [false, true]) {
            const edges = resolvedBestEdges
                .filter(edge => isDefined(getDisplaced(edge)) === isRescue)
                .sort(
                    (left, right) =>
                        left.expenseTransactionId - right.expenseTransactionId || refundEdgeMetrics.compareExpenseRank(left, right)
                );

            for (const edge of edges) {
                const displaced = getDisplaced(edge);

                if (context.ledger.canAssign(edge) && (!isDefined(displaced) || this.hasRoomForDisplaced(context, edge, displaced))) {
                    context.ledger.assign(edge);
                }
            }
        }
    }

    private hasRoomForDisplaced(
        context: RefundMatchContextInterface,
        edge: RefundEdgeRowInterface,
        displaced: RefundEdgeRowInterface
    ): boolean {
        return (
            displaced.confidenceBucket === edge.confidenceBucket &&
            context.refundEdgeListById.get(edge.refundTransactionId)?.length === 1 &&
            (context.refundEdgeListById.get(displaced.refundTransactionId) ?? []).some(
                alternative => refundEdgeMetrics.isEquivalentAlternative(alternative, displaced) && context.ledger.canAssign(alternative)
            )
        );
    }
}

export const refundForcedAssigner = new RefundForcedAssigner();
