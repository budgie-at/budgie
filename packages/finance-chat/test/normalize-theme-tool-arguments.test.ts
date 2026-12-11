import { describe, expect, it } from '@effect/vitest';

import { FinanceChatToolEnum } from '../src/engine/enum/finance-chat-tool.enum';
import { normalizeFinanceToolArguments } from '../src/engine/utils/normalize-finance-tool-arguments.util';

describe('normalizeFinanceToolArguments for UPDATE_THEME', () => {
    it('maps aliases and synonyms to the canonical arguments', () => {
        expect(
            normalizeFinanceToolArguments(FinanceChatToolEnum.UPDATE_THEME, {
                theme: 'dark',
                color: ' Teal ',
                corners: 'Rounded',
                spacing: 'tight',
                font_size: 'bigger'
            })
        ).toEqual({ preset: 'DEFAULT_DARK', accent: 'Teal', radius: 'ROUND', density: 'COMPACT', textSize: 'LARGE' });
    });

    it('upper-cases built-in theme names and joins words', () => {
        expect(normalizeFinanceToolArguments(FinanceChatToolEnum.UPDATE_THEME, { preset: 'high contrast' })).toEqual({
            preset: 'HIGH_CONTRAST'
        });
        expect(normalizeFinanceToolArguments(FinanceChatToolEnum.UPDATE_THEME, { preset: 'monochrome' })).toEqual({ preset: 'MONO' });
        expect(normalizeFinanceToolArguments(FinanceChatToolEnum.UPDATE_THEME, { preset: 'system' })).toEqual({
            preset: 'DEFAULT_SYSTEM'
        });
    });

    it('turns reset-like words into DEFAULT and keeps canonical names', () => {
        expect(
            normalizeFinanceToolArguments(FinanceChatToolEnum.UPDATE_THEME, { radius: 'normal', density: 'standard', textSize: 'reset' })
        ).toEqual({ radius: 'DEFAULT', density: 'DEFAULT', textSize: 'DEFAULT' });
        expect(normalizeFinanceToolArguments(FinanceChatToolEnum.UPDATE_THEME, { radius: 'sharp' })).toEqual({ radius: 'SHARP' });
    });

    it('drops empty strings and keeps color text untouched', () => {
        expect(
            normalizeFinanceToolArguments(FinanceChatToolEnum.UPDATE_THEME, { accent: '', background: '#101828', text_color: 'white' })
        ).toEqual({
            background: '#101828',
            text: 'white'
        });
    });

    it('ignores any arguments for DESCRIBE_THEME', () => {
        expect(normalizeFinanceToolArguments(FinanceChatToolEnum.DESCRIBE_THEME, { anything: 1 })).toEqual({});
    });
});
