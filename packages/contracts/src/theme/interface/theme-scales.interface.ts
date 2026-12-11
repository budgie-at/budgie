export interface ThemeScalesInterface {
    readonly spacing: number;
    readonly radius: number;
    readonly text: number;
    readonly overrides: Readonly<Partial<Record<string, number>>>;
}
