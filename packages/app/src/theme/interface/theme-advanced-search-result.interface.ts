import type { ThemeAdvancedRowInterface } from './theme-advanced-row.interface';

export interface ThemeAdvancedSearchResultInterface {
    readonly rows: readonly ThemeAdvancedRowInterface[];
    readonly total: number;
}
