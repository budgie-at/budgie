import { createLazyServiceLoader } from '../../@generic/utils/create-lazy-service-loader.util';

export const withSyncRepairService = createLazyServiceLoader(
    () => import('@budgie/sync'),
    ({ SyncRepairService }) => ({ service: SyncRepairService, layer: SyncRepairService.layer })
);
