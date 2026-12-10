import type { ThemeEditorSourceInterface } from './theme-editor-source.interface';
import type { ThemePaletteInterface, ThemePalettePatchInterface } from '@budgie/contracts';

export interface ThemeEditorContextInterface {
    readonly source: ThemeEditorSourceInterface;
    readonly palette: ThemePaletteInterface;
    readonly colors: Readonly<Record<string, string>>;
    readonly variables: Readonly<Record<string, string>>;
    readonly swatches: readonly string[];
    readonly preview: (patch: ThemePalettePatchInterface) => void;
    readonly commit: (patch: ThemePalettePatchInterface) => void;
    readonly resetToBase: () => void;
}
