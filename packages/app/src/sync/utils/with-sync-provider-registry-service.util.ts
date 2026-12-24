import { createLazyServiceLoader } from '../../@generic/utils/create-lazy-service-loader.util';

import type { P2pTransferTitleResolver } from '@budgie/consolidation';
import type { LedgerWorkload, TransferConsolidationBankFlow } from '@budgie/ledger';
import type { SyncFileReader, SyncProviderRegistryService, SyncRequestSigner, SyncWorkload } from '@budgie/sync';
import type * as Effect from 'effect/Effect';
import type * as HttpClient from 'effect/http/HttpClient';

const loadSyncProviderRegistryService = createLazyServiceLoader(
    () => import('@budgie/sync'),
    ({ SyncProviderRegistryService: Service }) => ({ service: Service, layer: Service.layer })
);

export const withSyncProviderRegistryService = <A, E, R>(
    use: (service: SyncProviderRegistryService['Service']) => Effect.Effect<A, E, R>
): Effect.Effect<
    A,
    E,
    | R
    | HttpClient.HttpClient
    | LedgerWorkload
    | P2pTransferTitleResolver
    | SyncFileReader
    | SyncRequestSigner
    | SyncWorkload
    | TransferConsolidationBankFlow
> => loadSyncProviderRegistryService(use);
