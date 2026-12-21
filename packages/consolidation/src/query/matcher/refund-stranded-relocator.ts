import { refundEdgeMetrics } from './refund-edge-metrics';

import type { RefundEdgeRowInterface } from '../interface/refund-edge-row.interface';
import type { RefundMatchContextInterface } from '../interface/refund-match-context.interface';
import type { RefundMatchLedger } from './refund-match-ledger';

class RefundStrandedRelocator {
    private static readonly maxMoveDepth = 3;

    assignStranded(context: RefundMatchContextInterface): void {
        for (const edges of context.autoRefundEdgeLists) {
            const [{ refundTransactionId }] = edges;

            if (!context.ledger.isUnsafe(refundTransactionId) && !context.ledger.isAssigned(refundTransactionId)) {
                edges.some(edge => this.assignByRelocatingHolders(context, edge));
            }
        }
    }

    private assignByRelocatingHolders(context: RefundMatchContextInterface, edge: RefundEdgeRowInterface): boolean {
        const moves: [RefundEdgeRowInterface, boolean][] = [];
        const isAssigned = this.makeRoom(context, edge, new Set(), moves);

        if (!isAssigned) {
            this.undoMoves(context.ledger, moves, 0);
        }

        return isAssigned;
    }

    private makeRoom(
        context: RefundMatchContextInterface,
        edge: RefundEdgeRowInterface,
        pathExpenseIds: ReadonlySet<number>,
        moves: [RefundEdgeRowInterface, boolean][]
    ): boolean {
        const { ledger } = context;

        if (ledger.canAssign(edge)) {
            ledger.assign(edge);
            moves.push([edge, true]);

            return true;
        }

        if (pathExpenseIds.size === RefundStrandedRelocator.maxMoveDepth) {
            return false;
        }

        const nextPathExpenseIds = new Set([...pathExpenseIds, edge.expenseTransactionId]);
        const holders = ledger.assignments.filter(
            holder =>
                holder.expenseTransactionId === edge.expenseTransactionId &&
                holder.confidenceBucket === edge.confidenceBucket &&
                this.isRelocatable(holder)
        );

        return holders.some(holder => {
            const mark = moves.length;

            ledger.release(holder);
            moves.push([holder, false]);

            const isMoved = this.findAlternatives(context, holder, nextPathExpenseIds).some(alternative => {
                const alternativeMark = moves.length;
                const isPlaced = this.makeRoom(context, alternative, nextPathExpenseIds, moves);

                if (!isPlaced) {
                    this.undoMoves(ledger, moves, alternativeMark);
                }

                return isPlaced;
            });

            if (!isMoved) {
                this.undoMoves(ledger, moves, mark);

                return false;
            }

            if (!ledger.canAssign(edge)) {
                return false;
            }

            ledger.assign(edge);
            moves.push([edge, true]);

            return true;
        });
    }

    private findAlternatives(
        context: RefundMatchContextInterface,
        holder: RefundEdgeRowInterface,
        pathExpenseIds: ReadonlySet<number>
    ): RefundEdgeRowInterface[] {
        return (context.refundEdgeListById.get(holder.refundTransactionId) ?? []).filter(
            candidate =>
                !pathExpenseIds.has(candidate.expenseTransactionId) &&
                candidate.confidenceBucket === holder.confidenceBucket &&
                candidate.expenseAutoNormTitle === holder.expenseAutoNormTitle &&
                this.isRelocatable(candidate)
        );
    }

    private undoMoves(ledger: RefundMatchLedger, moves: [RefundEdgeRowInterface, boolean][], mark: number): void {
        for (const [edge, isAssigned] of moves.splice(mark).toReversed()) {
            if (isAssigned) {
                ledger.release(edge);
            } else {
                ledger.assign(edge);
            }
        }
    }

    private isRelocatable(edge: RefundEdgeRowInterface): boolean {
        return !refundEdgeMetrics.isFeeBucket(edge) && !refundEdgeMetrics.isOriginalAmountReversal(edge);
    }
}

export const refundStrandedRelocator = new RefundStrandedRelocator();
