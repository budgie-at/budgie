import { createContext } from 'react';

import { emptyFn } from '@rnw-community/shared';

import type { YieldSelectionContextInterface } from '../interface/yield-selection-context.interface';

export const YieldSelectionContext = createContext<YieldSelectionContextInterface>({
    selectedIndex: null,
    isPeriodCaption: false,
    selectIndex: emptyFn,
    cancelScrub: emptyFn
});
