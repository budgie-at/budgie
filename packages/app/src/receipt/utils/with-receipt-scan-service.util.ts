import { createLazyServiceLoader } from '../../@generic/utils/create-lazy-service-loader.util';

export const withReceiptScanService = createLazyServiceLoader(
    () => import('../service/receipt-scan.service'),
    ({ ReceiptScanService }) => ({ service: ReceiptScanService, layer: ReceiptScanService.layer })
);
