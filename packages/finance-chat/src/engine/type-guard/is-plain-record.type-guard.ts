import { isDefined } from '@rnw-community/shared';

export const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && isDefined(value) && !Array.isArray(value);
