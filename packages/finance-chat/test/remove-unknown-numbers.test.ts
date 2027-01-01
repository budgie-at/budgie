import { describe, expect, it } from 'bun:test';

import { readFinanceNumbers } from '../src/engine/utils/read-finance-numbers.util';
import { removeUnknownNumbers } from '../src/engine/utils/remove-unknown-numbers.util';

const EVIDENCE = new Set(readFinanceNumbers('€1,475.98\n4.8\n11\n2026-06-15\n-€50\n€1.50\n€5\n15%', true));

describe('removeUnknownNumbers', () => {
    it.each([
        'You keep €1,475.98.',
        'Du behältst 1.475,98 €.',
        'Вам залишиться 1 475,98 €.',
        'Your balance is 1 475,98 EUR.',
        'It lasts 4,8 months.',
        'That was 11 visits until 2026-06-15.',
        'Net change: −50,00 €.',
        'Net change: -€50.00.',
        'That is 15%.'
    ])('keeps an answer whose numbers were read: %s', answer => {
        expect(removeUnknownNumbers(answer, EVIDENCE)).toBe(answer);
    });

    it.each([
        'You keep €1,476.',
        'You keep €1,475.',
        'You have €1.500.',
        'You have €1,500.',
        'You have €50.',
        'You have −€5.',
        'You have €11.',
        'You have €15.',
        'You have €2026.',
        'You have $5.',
        'You have €5k.',
        'You have €5e5.',
        'You have €٥.',
        'You beat it by 11%.',
        'It lasts 2.5 years.'
    ])('drops unverified figures: %s', answer => {
        expect(removeUnknownNumbers(answer, EVIDENCE)).toBe('');
    });

    it('drops only the sentence with a number that was never read', () => {
        expect(removeUnknownNumbers('You keep €1,475.98. That is €375 a month! You can see the rest below.', EVIDENCE)).toBe(
            'You keep €1,475.98. You can see the rest below.'
        );
    });
});
