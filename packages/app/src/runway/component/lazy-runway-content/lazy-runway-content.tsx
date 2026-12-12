import { lazy } from 'react';

export const LazyRunwayContent = lazy(() => import('../runway-content/runway-content').then(module => ({ default: module.RunwayContent })));
