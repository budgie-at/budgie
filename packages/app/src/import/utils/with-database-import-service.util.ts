import { createLazyServiceLoader } from '../../@generic/utils/create-lazy-service-loader.util';

export const withDatabaseImportService = createLazyServiceLoader(
    () => import('../service/database-import.service'),
    ({ DatabaseImportService }) => ({ service: DatabaseImportService, layer: DatabaseImportService.layer })
);
