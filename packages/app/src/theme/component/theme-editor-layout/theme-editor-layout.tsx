import { useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';
import { View } from 'react-native';

import { BottomChromeInsetProvider, ScreenChromeFrame } from '@rnw-community/react-native-screen-chrome';

import { FixedChromeHeader } from '../../../@generic/component/fixed-chrome-header/fixed-chrome-header';
import { FixedChromeScroll } from '../../../@generic/component/fixed-chrome-scroll/fixed-chrome-scroll';
import { GoBackButton } from '../../../@generic/component/go-back-button/go-back-button';
import { ScreenChromeThemeProvider } from '../../../@generic/provider/screen-chrome-theme.provider';
import { THEME_EDITOR_PREVIEW_HEIGHT } from '../../constant/theme-editor-preview-height.constant';
import { ColorRoleSectionEnum } from '../../enum/color-role-section.enum';
import { ThemeEditorAdvancedSection } from '../theme-editor-advanced-section/theme-editor-advanced-section';
import { ThemeEditorColorSection } from '../theme-editor-color-section/theme-editor-color-section';
import { ThemeEditorHeaderMenu } from '../theme-editor-header-menu/theme-editor-header-menu';
import { ThemeEditorNotice } from '../theme-editor-notice/theme-editor-notice';
import { ThemeEditorPinnedPreview } from '../theme-editor-pinned-preview/theme-editor-pinned-preview';
import { ThemeEditorScaleSection } from '../theme-editor-scale-section/theme-editor-scale-section';
import { ThemeEditorSelector } from '../theme-editor-screen/theme-editor.selector';

const PREVIEW_SPACER_STYLE = { height: THEME_EDITOR_PREVIEW_HEIGHT };

const handleGoBack = () => void router.back();

export const ThemeEditorLayout = () => {
    const { t } = useLingui();

    return (
        <ScreenChromeThemeProvider>
            <BottomChromeInsetProvider>
                <ScreenChromeFrame>
                    <FixedChromeScroll testID={ThemeEditorSelector.Container}>
                        <View style={PREVIEW_SPACER_STYLE} />
                        <ThemeEditorNotice />
                        {Object.values(ColorRoleSectionEnum).map(section => (
                            <ThemeEditorColorSection key={section} section={section} />
                        ))}
                        <ThemeEditorScaleSection />
                        <ThemeEditorAdvancedSection />
                    </FixedChromeScroll>
                    <FixedChromeHeader
                        title={t`Customize theme`}
                        leading={<GoBackButton onPress={handleGoBack} />}
                        trailing={<ThemeEditorHeaderMenu />}
                    />
                    <ThemeEditorPinnedPreview />
                </ScreenChromeFrame>
            </BottomChromeInsetProvider>
        </ScreenChromeThemeProvider>
    );
};
