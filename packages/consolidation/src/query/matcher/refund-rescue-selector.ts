import { refundGraphWalker } from './refund-graph-walker';

import type { RefundMatchContextInterface } from '../interface/refund-match-context.interface';

class RefundRescueSelector {
    selectRescuedRefundIds(
        baseContext: RefundMatchContextInterface,
        guarded: RefundMatchContextInterface,
        rescued: RefundMatchContextInterface
    ): Set<number> {
        const visitedRefundIds = new Set<number>();
        const rescuedRefundIds = new Set<number>();

        for (const [{ refundTransactionId }] of baseContext.autoRefundEdgeLists) {
            const componentRefundIds: number[] = [];

            refundGraphWalker.walk(baseContext, [refundTransactionId], id => {
                const isNew = !visitedRefundIds.has(id);

                if (isNew) {
                    visitedRefundIds.add(id);
                    componentRefundIds.push(id);
                }

                return isNew;
            });

            if (
                componentRefundIds.filter(id => rescued.ledger.isAssigned(id)).length >
                componentRefundIds.filter(id => guarded.ledger.isAssigned(id)).length
            ) {
                componentRefundIds.forEach(id => rescuedRefundIds.add(id));
            }
        }

        return rescuedRefundIds;
    }
}

export const refundRescueSelector = new RefundRescueSelector();
