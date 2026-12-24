import { lazy } from 'react';

export const LazyRecurringPane = lazy(() => import('../recurring-pane/recurring-pane').then(module => ({ default: module.RecurringPane })));
