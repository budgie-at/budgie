import { SingleStepMorphingSheet } from '../@generic/component/single-step-morphing-sheet/single-step-morphing-sheet';
import { useModalRoute } from '../@generic/hook/use-modal-route/use-modal-route.hook';
import { useMorphingSheetResult } from '../@generic/hook/use-morphing-sheet-result.hook';
import { ThemeColorPickerContent } from '../theme/component/theme-color-picker-content/theme-color-picker-content';
import { DEFAULT_THEME_PICKER_COLOR } from '../theme/constant/default-theme-picker-color.constant';

import type { ModalResult } from '../@generic/type/modal-result.type';

export default function ThemeColorPickerModal() {
    const { params: currentParams, resolve: resolveThemeColorPicker } = useModalRoute('/theme-color-picker');
    const { handleCommit, handleDismissed } = useMorphingSheetResult<ModalResult<'/theme-color-picker'>>(resolveThemeColorPicker);

    return (
        <SingleStepMorphingSheet onDismiss={handleDismissed}>
            <ThemeColorPickerContent
                title={currentParams?.title ?? ''}
                color={currentParams?.color ?? DEFAULT_THEME_PICKER_COLOR}
                swatches={currentParams?.swatches ?? []}
                onCommit={handleCommit}
            />
        </SingleStepMorphingSheet>
    );
}
