import { createLazyServiceLoader } from '../../@generic/utils/create-lazy-service-loader.util';

export const withInzhurSetupService = createLazyServiceLoader(
    () => import('@budgie/sync'),
    ({ InzhurSetupService }) => ({ service: InzhurSetupService, layer: InzhurSetupService.layer })
);
