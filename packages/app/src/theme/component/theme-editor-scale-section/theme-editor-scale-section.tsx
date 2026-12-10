import { useLingui } from '@lingui/react/macro';

import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { THEME_SCALE_SLIDERS } from '../../constant/theme-scale-sliders.constant';
import { ThemeEditorScaleSlider } from '../theme-editor-scale-slider/theme-editor-scale-slider';

export const ThemeEditorScaleSection = () => {
    const { t } = useLingui();

    return (
        <GroupedListSection title={t`Shape and size`}>
            {Object.values(THEME_SCALE_SLIDERS).map(config => (
                <ThemeEditorScaleSlider key={config.key} config={config} />
            ))}
        </GroupedListSection>
    );
};
