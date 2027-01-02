export const normalizeFinanceQuestion = (question: string): string =>
    question
        .trim()
        .replace(/^¿/u, '')
        .replace(/[?.!]+$/u, '')
        .trimEnd()
        .replaceAll(/\s+/gu, ' ');
