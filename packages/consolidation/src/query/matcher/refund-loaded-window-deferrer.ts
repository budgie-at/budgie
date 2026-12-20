import { REFUND_TIME_WINDOW_SECONDS } from '@budgie/contracts';

import { isDefined } from '@rnw-community/shared';

import { refundGraphWalker } from './refund-graph-walker';

import type { RefundMatchContextInterface } from '../interface/refund-match-context.interface';

class RefundLoadedWindowDeferrer {
    defer(context: RefundMatchContextInterface): void {
        const { window } = context;

        if (isDefined(window)) {
            refundGraphWalker.walk(
                context,
                context.autoRefundEdgeLists
                    .filter(
                        edges =>
                            edges[0].refundOperatedAt - REFUND_TIME_WINDOW_SECONDS < window.loadedFrom ||
                            edges.some(edge => edge.expenseOperatedAt + REFUND_TIME_WINDOW_SECONDS > window.loadedTo)
                    )
                    .map(edges => edges[0].refundTransactionId),
                refundTransactionId => context.ledger.markUnsafe(refundTransactionId)
            );
        }
    }
}

export const refundLoadedWindowDeferrer = new RefundLoadedWindowDeferrer();
