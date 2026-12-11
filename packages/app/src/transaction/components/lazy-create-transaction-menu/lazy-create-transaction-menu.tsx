import { lazy } from 'react';

export const LazyCreateTransactionMenu = lazy(() =>
    import('../create-transaction-menu/create-transaction-menu').then(module => ({ default: module.CreateTransactionMenu }))
);
