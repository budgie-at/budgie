import { readFinanceNumbers } from './read-finance-numbers.util';

const SENTENCE_BREAK_PATTERN = /(?<=[.!?…])(?=\s)|(?<=\n)/u;

export const removeUnknownNumbers = (answer: string, evidence: ReadonlySet<string>): string =>
    answer
        .split(SENTENCE_BREAK_PATTERN)
        .filter(sentence => readFinanceNumbers(sentence).every(token => evidence.has(token)))
        .join('')
        .trim();
