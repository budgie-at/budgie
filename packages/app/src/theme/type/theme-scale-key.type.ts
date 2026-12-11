import type { ThemeScalesInterface } from '@budgie/contracts';

export type ThemeScaleKeyType = Exclude<keyof ThemeScalesInterface, 'overrides'>;
