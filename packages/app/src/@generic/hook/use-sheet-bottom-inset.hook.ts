import { use } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MORPHING_SHEET_GAP } from '../constant/morphing-sheet-gap.constant';
import { SheetContentInsetContext } from '../context/sheet-content-inset.context';

const MIN_BOTTOM_INSET = 16;

export const useSheetBottomInset = () => {
    const contentInset = use(SheetContentInsetContext);
    const { bottom } = useSafeAreaInsets();

    return contentInset ?? Math.max(bottom - MORPHING_SHEET_GAP, MIN_BOTTOM_INSET);
};
