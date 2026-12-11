import { describe, expect, it } from '@effect/vitest';

import { toUniwindVariables } from '../src/theme/utils/to-uniwind-variables.util';

describe('toUniwindVariables', () => {
    it('converts rem values to px numbers at the 14px root', () => {
        expect(toUniwindVariables({ '--padding-md': '0.571rem', '--margin-8xl': '2rem', '--radius-md': '0rem' })).toEqual({
            '--padding-md': 7.994,
            '--margin-8xl': 28,
            '--radius-md': 0
        });
    });

    it('passes colors through untouched', () => {
        expect(
            toUniwindVariables({ '--color-surface': 'rgb(255, 255, 255)', '--color-surface-fill': 'rgba(118, 118, 128, 0.12)' })
        ).toEqual({
            '--color-surface': 'rgb(255, 255, 255)',
            '--color-surface-fill': 'rgba(118, 118, 128, 0.12)'
        });
    });
});
