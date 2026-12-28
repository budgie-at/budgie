import type { Db } from '@budgie/contracts';
import type { TransactionTransferService } from '@budgie/ledger';
import type * as Effect from 'effect/Effect';

export type ConvertTransfersType = (
    targetAccountIdsByTransaction: ReadonlyMap<number, readonly number[]>
) => Effect.Effect<readonly number[], Effect.Error<ReturnType<TransactionTransferService['Service']['convertToTransferAccount']>>, Db>;
