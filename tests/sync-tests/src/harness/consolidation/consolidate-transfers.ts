import { AccountBalanceIncrementalService, TransferConsolidationService } from '@budgie/ledger';
import * as Effect from 'effect/Effect';

export const consolidateTransfers = Effect.gen(function* () {
    yield* (yield* AccountBalanceIncrementalService).updateAllBalances(false);
    const transferConsolidationService = yield* TransferConsolidationService;
    yield* transferConsolidationService.consolidate(null);
    yield* transferConsolidationService.consolidate(null);
});
