import type { FinanceToolFieldInterface } from '@budgie/ai';

export const toFieldRecord = (fields: readonly FinanceToolFieldInterface[]): Record<string, string> =>
    Object.fromEntries(fields.map(({ key, value }) => [key, value]));
