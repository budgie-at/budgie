export interface ResolvedThemeInterface {
    readonly uniwindTheme: 'light' | 'dark' | 'system';
    readonly light: Readonly<Record<string, string>> | null;
    readonly dark: Readonly<Record<string, string>> | null;
}
