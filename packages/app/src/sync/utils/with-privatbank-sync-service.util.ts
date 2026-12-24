import { createLazyServiceLoader } from '../../@generic/utils/create-lazy-service-loader.util';

export const withPrivatbankSyncService = createLazyServiceLoader(
    () => import('@budgie/sync'),
    ({ PrivatbankSyncService }) => ({ service: PrivatbankSyncService, layer: PrivatbankSyncService.layer })
);
