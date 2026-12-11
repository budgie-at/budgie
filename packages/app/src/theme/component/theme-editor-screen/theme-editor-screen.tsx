import { isDefined } from '@rnw-community/shared';

import { useThemeEditorSource } from '../../hook/use-theme-editor-source.hook';
import { ThemeEditorLayout } from '../theme-editor-layout/theme-editor-layout';
import { ThemeEditorProvider } from '../theme-editor-provider/theme-editor-provider';

export const ThemeEditorScreen = () => {
    const source = useThemeEditorSource();

    if (!isDefined(source)) {
        return null;
    }

    return (
        <ThemeEditorProvider source={source}>
            <ThemeEditorLayout />
        </ThemeEditorProvider>
    );
};
