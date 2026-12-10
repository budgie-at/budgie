import { useAtomValue } from '@effect/atom-react/Hooks';

import { isAccessibilityTextSizeAtom } from '../constant/font-scale-atom.constant';

export const useIsAccessibilityTextSize = (): boolean => useAtomValue(isAccessibilityTextSizeAtom);
