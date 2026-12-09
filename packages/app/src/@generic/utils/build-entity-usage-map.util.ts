import { isDefined } from '@rnw-community/shared';

import type { IdInterface } from '../interface/id.interface';

export const buildEntityUsageMap = <T extends IdInterface>(usage: readonly T[] | null | undefined): ReadonlyMap<number, T> | null =>
    isDefined(usage) ? new Map(usage.map(entry => [entry.id, entry])) : null;
