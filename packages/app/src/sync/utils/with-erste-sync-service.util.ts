import { createLazyServiceLoader } from '../../@generic/utils/create-lazy-service-loader.util';

export const withErsteSyncService = createLazyServiceLoader(
    () => import('@budgie/sync'),
    ({ ErsteSyncService }) => ({ service: ErsteSyncService, layer: ErsteSyncService.layer })
);
