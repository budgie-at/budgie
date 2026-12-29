import { sql } from 'drizzle-orm';

import { OWN_SYNC_ZONES } from '../constant/own-sync-zones.constant';

import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';

export const isOwnRow = (table: { readonly syncZone: AnySQLiteColumn }) => sql`+${table.syncZone} IN ${OWN_SYNC_ZONES}`;
