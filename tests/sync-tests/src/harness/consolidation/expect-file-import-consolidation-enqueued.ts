import { expect } from 'bun:test';

import { TransferConsolidationDrainerService } from '@budgie/sync';
import * as Effect from 'effect/Effect';

export const expectFileImportConsolidationEnqueued = Effect.fnUntraced(function* (transactionId: number | undefined) {
    const transferConsolidationDrainerService = yield* TransferConsolidationDrainerService;

    expect(transactionId).toBeTypeOf('number');
    expect(transferConsolidationDrainerService.enqueue).toHaveBeenCalledTimes(1);
    expect(transferConsolidationDrainerService.enqueue).toHaveBeenCalledWith(
        expect.objectContaining({
            transactionIds: [transactionId]
        })
    );
});
