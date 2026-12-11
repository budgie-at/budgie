import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import { beforeEach, vi } from 'vitest';

import { ThemeBootCacheService } from '../src/theme/service/theme-boot-cache.service';

import { resetStorage, storage } from './fixture/expo-file-system-fake';

import type { ResolvedThemeInterface } from '@budgie/contracts';

vi.mock('expo-file-system', () => import('./fixture/expo-file-system-fake'));

const CACHE_URI = 'documents/theme-boot-cache.json';

const RESOLVED_THEME: ResolvedThemeInterface = {
    uniwindTheme: 'system',
    light: { '--color-surface': 'rgb(255, 255, 255)', '--padding-md': '0.571rem' },
    dark: { '--color-surface': 'rgb(0, 0, 0)', '--padding-md': '0.571rem' }
};

const provide = <A, E>(effect: Effect.Effect<A, E, ThemeBootCacheService>) => effect.pipe(Effect.provide(ThemeBootCacheService.layer));

describe('ThemeBootCacheService', () => {
    beforeEach(resetStorage);

    it.effect('returns null when no cache file exists', () =>
        provide(Effect.flatMap(ThemeBootCacheService, service => service.read)).pipe(
            Effect.tap(theme =>
                Effect.sync(() => {
                    expect(theme).toBeNull();
                })
            )
        )
    );

    it.effect('reads back what it wrote', () =>
        provide(
            Effect.gen(function* () {
                const service = yield* ThemeBootCacheService;

                yield* service.write(RESOLVED_THEME);

                expect(yield* service.read).toEqual(RESOLVED_THEME);
            })
        )
    );

    it.effect('overwrites the previous value', () =>
        provide(
            Effect.gen(function* () {
                const service = yield* ThemeBootCacheService;
                const next: ResolvedThemeInterface = { uniwindTheme: 'dark', light: null, dark: { '--color-surface': 'rgb(0, 0, 0)' } };

                yield* service.write(RESOLVED_THEME);
                yield* service.write(next);

                expect(yield* service.read).toEqual(next);
            })
        )
    );

    it.effect('treats a corrupt file as no cache', () =>
        provide(
            Effect.gen(function* () {
                const service = yield* ThemeBootCacheService;

                storage.files.set(CACHE_URI, '{not json');

                expect(yield* service.read).toBeNull();
            })
        )
    );

    it.effect('treats a file with the wrong shape as no cache', () =>
        provide(
            Effect.gen(function* () {
                const service = yield* ThemeBootCacheService;

                storage.files.set(CACHE_URI, '{"uniwindTheme":"sepia","light":null,"dark":null}');

                expect(yield* service.read).toBeNull();
            })
        )
    );
});
