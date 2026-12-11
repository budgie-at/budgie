import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

import { SettingsEntityTable } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { testDb, TestLayer } from '../../harness';

const MIGRATIONS_FOLDER = resolve(process.cwd(), '../../packages/app/drizzle');
const MIGRATION_NAME = readdirSync(MIGRATIONS_FOLDER).find(name => name.endsWith('_theme_preset_mapping'));
const MIGRATION_STATEMENTS = (
    isDefined(MIGRATION_NAME) ? readFileSync(resolve(MIGRATIONS_FOLDER, MIGRATION_NAME, 'migration.sql'), 'utf8') : ''
).split('--> statement-breakpoint');

describe('settings/theme-preset-migration', () => {
    it.effect.each([
        ['LIGHT', 'DEFAULT_LIGHT'],
        ['DARK', 'DEFAULT_DARK'],
        ['SYSTEM', 'DEFAULT_SYSTEM']
    ])('maps the legacy %s theme to %s', ([legacyTheme, expectedKey]) =>
        Effect.gen(function* () {
            yield* Effect.forEach(
                [
                    "ALTER TABLE settings ADD theme text DEFAULT 'SYSTEM' NOT NULL",
                    `UPDATE settings SET theme = '${legacyTheme}', active_theme_key = 'DEFAULT_SYSTEM'`,
                    ...MIGRATION_STATEMENTS,
                    'ALTER TABLE settings DROP COLUMN theme'
                ],
                statement => testDb.$client.unsafe(statement).raw,
                { discard: true }
            );
            const [settings] = yield* testDb.select().from(SettingsEntityTable);

            expect(settings).toMatchObject({ activeThemeKey: expectedKey, activeCustomThemeId: null });
        }).pipe(Effect.provide(TestLayer))
    );

    it('finds the migration', () => {
        expect(MIGRATION_NAME).toBeDefined();
    });
});
