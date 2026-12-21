import { REFUND_MERCHANT_MATCHED_BUCKETS } from '../constant/refund-merchant-matched-buckets.constant';

import { refundEdgeMetrics } from './refund-edge-metrics';

import type { RefundEdgeRowInterface } from '../interface/refund-edge-row.interface';
import type { RefundMatchContextInterface } from '../interface/refund-match-context.interface';
import type { RefundMatchLedger } from './refund-match-ledger';

export class RefundStrandedRelocator {
    private static readonly maxMoveDepth = 3;

    private static readonly maxMoveAttempts = 256;

    private readonly ledger: RefundMatchLedger;

    private readonly moves: [RefundEdgeRowInterface, boolean][] = [];

    private remainingMoveAttempts = 0;

    constructor(private readonly context: RefundMatchContextInterface) {
        this.ledger = context.ledger;
    }

    assignStranded(): void {
        for (const edges of this.context.autoRefundEdgeLists) {
            const [{ refundTransactionId }] = edges;

            if (!this.ledger.isUnsafe(refundTransactionId) && !this.ledger.isAssigned(refundTransactionId)) {
                edges.some(edge => {
                    this.remainingMoveAttempts = RefundStrandedRelocator.maxMoveAttempts;

                    return this.makeRoom(edge, new Set(), () => true);
                });
            }
        }
    }

    private makeRoom(edge: RefundEdgeRowInterface, pathExpenseIds: ReadonlySet<number>, onAssigned: () => boolean): boolean {
        if (this.ledger.canAssign(edge)) {
            return this.assignThen(edge, onAssigned);
        }

        if (pathExpenseIds.size === RefundStrandedRelocator.maxMoveDepth) {
            return false;
        }

        const holders = this.ledger.assignments.filter(
            holder =>
                holder.expenseTransactionId === edge.expenseTransactionId && this.canDisplace(holder, edge) && this.isRelocatable(holder)
        );
        const sufficientHolders = holders.filter(holder => this.isSufficientMove(holder, edge));

        return this.moveHolders(
            edge,
            [...sufficientHolders, ...holders.filter(holder => !sufficientHolders.includes(holder))],
            new Set([...pathExpenseIds, edge.expenseTransactionId]),
            onAssigned
        );
    }

    private moveHolders(
        edge: RefundEdgeRowInterface,
        holders: readonly RefundEdgeRowInterface[],
        pathExpenseIds: ReadonlySet<number>,
        onAssigned: () => boolean
    ): boolean {
        if (this.ledger.canAssign(edge)) {
            return this.assignThen(edge, onAssigned);
        }

        return holders.some((holder, index) => {
            if (this.remainingMoveAttempts === 0) {
                return false;
            }

            this.remainingMoveAttempts -= 1;
            const mark = this.moves.length;

            this.ledger.release(holder);
            this.moves.push([holder, false]);

            const isMoved = this.findAlternatives(holder, pathExpenseIds).some(alternative =>
                this.makeRoom(alternative, pathExpenseIds, () =>
                    this.moveHolders(edge, holders.slice(index + 1), pathExpenseIds, onAssigned)
                )
            );

            if (!isMoved) {
                this.undoMoves(mark);
            }

            return isMoved;
        });
    }

    private assignThen(edge: RefundEdgeRowInterface, onAssigned: () => boolean): boolean {
        const mark = this.moves.length;

        this.ledger.assign(edge);
        this.moves.push([edge, true]);

        if (onAssigned()) {
            return true;
        }

        this.undoMoves(mark);

        return false;
    }

    private findAlternatives(holder: RefundEdgeRowInterface, pathExpenseIds: ReadonlySet<number>): RefundEdgeRowInterface[] {
        return (this.context.refundEdgeListById.get(holder.refundTransactionId) ?? []).filter(
            candidate =>
                !pathExpenseIds.has(candidate.expenseTransactionId) &&
                candidate.confidenceBucket === holder.confidenceBucket &&
                candidate.expenseAutoNormTitle === holder.expenseAutoNormTitle &&
                this.isRelocatable(candidate)
        );
    }

    private isSufficientMove(holder: RefundEdgeRowInterface, edge: RefundEdgeRowInterface): boolean {
        return (
            !refundEdgeMetrics.isOriginalAmountReversal(edge) &&
            refundEdgeMetrics.getMeasure(edge) <= this.ledger.getRemaining(edge) + holder.refundAmount
        );
    }

    private canDisplace(holder: RefundEdgeRowInterface, edge: RefundEdgeRowInterface): boolean {
        return (
            holder.confidenceBucket === edge.confidenceBucket ||
            (REFUND_MERCHANT_MATCHED_BUCKETS.has(holder.confidenceBucket) && REFUND_MERCHANT_MATCHED_BUCKETS.has(edge.confidenceBucket))
        );
    }

    private undoMoves(mark: number): void {
        for (const [edge, isAssigned] of this.moves.splice(mark).toReversed()) {
            if (isAssigned) {
                this.ledger.release(edge);
            } else {
                this.ledger.assign(edge);
            }
        }
    }

    private isRelocatable(edge: RefundEdgeRowInterface): boolean {
        return !refundEdgeMetrics.isFeeBucket(edge) && !refundEdgeMetrics.isOriginalAmountReversal(edge);
    }
}
