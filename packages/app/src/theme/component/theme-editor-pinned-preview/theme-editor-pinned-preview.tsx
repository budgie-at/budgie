import { ColorRoleEnum, rgbaToHex } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { use } from 'react';
import { View } from 'react-native';

import { useScreenChrome } from '@rnw-community/react-native-screen-chrome';

import { THEME_EDITOR_PREVIEW_HEIGHT } from '../../constant/theme-editor-preview-height.constant';
import { ThemeEditorContext } from '../../context/theme-editor.context';
import { ThemeEditorSelector } from '../theme-editor-screen/theme-editor.selector';
import { ThemePreview } from '../theme-preview/theme-preview';

export const ThemeEditorPinnedPreview = () => {
    const { t } = useLingui();
    const { config } = useScreenChrome();
    const { variables, palette } = use(ThemeEditorContext);
    const accentHex = rgbaToHex(palette.roles[ColorRoleEnum.ACCENT]);
    const accessibilityLabel = t`Theme preview, accent ${accentHex}`;
    const style = { top: config.headerHeight, height: THEME_EDITOR_PREVIEW_HEIGHT };

    return (
        <View className="absolute inset-x-0 bg-surface px-5xl pb-md" style={style} pointerEvents="box-none">
            <ThemePreview variables={variables} accessibilityLabel={accessibilityLabel} testID={ThemeEditorSelector.Preview} />
        </View>
    );
};
