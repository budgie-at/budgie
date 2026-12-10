import type { ThemeScaleKeyType } from '../../type/theme-scale-key.type';
import type { ColorRoleEnum } from '@budgie/contracts';

export const ThemeEditorSelector = {
    Container: 'ThemeEditor.Container',
    Preview: 'ThemeEditor.Preview',
    MenuButton: 'ThemeEditor.MenuButton',
    ResetToBaseItem: 'ThemeEditor.ResetToBaseItem',
    AdvancedSearch: 'ThemeEditor.AdvancedSearch',
    ColorRow: (role: ColorRoleEnum) => `ThemeEditor.ColorRow.${role}` as const,
    ColorRowReset: (role: ColorRoleEnum) => `ThemeEditor.ColorRowReset.${role}` as const,
    ScaleSlider: (key: ThemeScaleKeyType) => `ThemeEditor.ScaleSlider.${key}` as const,
    AdvancedColorRow: (name: string) => `ThemeEditor.AdvancedColorRow.${name}` as const,
    AdvancedScaleRow: (name: string) => `ThemeEditor.AdvancedScaleRow.${name}` as const,
    AdvancedRowReset: (name: string) => `ThemeEditor.AdvancedRowReset.${name}` as const
} as const;
