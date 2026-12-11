import type { ThemeScalesInterface } from './theme-scales.interface';

export interface ThemeScaleGroupInterface {
    readonly namespace: string;
    readonly steps: Readonly<Record<string, number>>;
    readonly multiplier: (scales: ThemeScalesInterface) => number;
}
