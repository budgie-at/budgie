import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { formatToMillis } from 'drizzle-orm/migrator.utils';

import { isDefined } from '@rnw-community/shared';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DRIZZLE_DIR = resolve(SCRIPT_DIR, '../drizzle');
const MIGRATIONS_FILE = join(DRIZZLE_DIR, 'migrations.js');
const LATEST_MIGRATION_FILE = join(DRIZZLE_DIR, 'latest-migration.json');

const names = [...readFileSync(MIGRATIONS_FILE, 'utf8').matchAll(/"(\d{14}_[^"]+)"\s*:/gu)].map(match => match[1]).sort();
const latestName = names.at(-1);

if (!isDefined(latestName)) {
    throw new Error(`No migrations found in ${MIGRATIONS_FILE}`);
}

const createdAt = formatToMillis(latestName.slice(0, 14));

writeFileSync(LATEST_MIGRATION_FILE, `${JSON.stringify({ name: latestName, createdAt, names }, null, 4)}\n`);
