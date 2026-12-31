import { createContext } from 'react';

import type { SharedValue } from 'react-native-reanimated';

export const SheetEdgeOffsetContext = createContext<SharedValue<number> | null>(null);
