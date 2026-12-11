import type { IdInterface } from '../interface/id.interface';

export const buildEntityUsageMap = <T extends IdInterface>(usage: readonly T[]): ReadonlyMap<number, T> =>
    new Map(usage.map(entry => [entry.id, entry]));
