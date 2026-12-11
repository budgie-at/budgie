import {
    ColorRoleEnum,
    SettingsRepository,
    ThemeModeEnum,
    ThemePresetEnum,
    UiThemeNotFoundError,
    UiThemeRepository,
    UiThemeService,
    contrastRatio,
    decodeStoredPalette,
    rgb
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { TestLayer } from '../../harness';

const ACCENT_PATCH = { roles: { [ColorRoleEnum.ACCENT]: rgb(10, 20, 30) } };

const editLightPreset = Effect.flatMap(UiThemeService, uiThemeService =>
    uiThemeService.updatePalette({ presetKey: ThemePresetEnum.DEFAULT_LIGHT }, ACCENT_PATCH, ThemeModeEnum.LIGHT)
);

const selectedSettings = Effect.flatMap(SettingsRepository, settingsRepository => settingsRepository.getSettings());

describe('settings/ui-theme', () => {
    it.effect('selects a preset and clears the custom selection', () =>
        Effect.gen(function* () {
            const uiThemeService = yield* UiThemeService;

            yield* uiThemeService.select({ presetKey: ThemePresetEnum.DEFAULT_DARK });

            expect(yield* selectedSettings).toMatchObject({ activeThemeKey: ThemePresetEnum.DEFAULT_DARK, activeCustomThemeId: null });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('copies DEFAULT_SYSTEM on first edit in the current mode and selects the copy', () =>
        Effect.gen(function* () {
            const uiThemeService = yield* UiThemeService;
            const uiThemeRepository = yield* UiThemeRepository;

            const customThemeId = yield* uiThemeService.updatePalette(
                { presetKey: ThemePresetEnum.DEFAULT_SYSTEM },
                ACCENT_PATCH,
                ThemeModeEnum.DARK
            );
            const theme = yield* uiThemeRepository.findById(customThemeId);

            expect(theme).toMatchObject({
                name: 'Default (edited)',
                basePresetKey: ThemePresetEnum.DEFAULT_SYSTEM,
                mode: ThemeModeEnum.DARK
            });
            expect(
                decodeStoredPalette(theme?.palette, ThemePresetEnum.DEFAULT_SYSTEM, ThemeModeEnum.DARK).roles[ColorRoleEnum.ACCENT]
            ).toEqual(rgb(10, 20, 30));
            expect(yield* selectedSettings).toMatchObject({
                activeThemeKey: ThemePresetEnum.DEFAULT_SYSTEM,
                activeCustomThemeId: customThemeId
            });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('edits an existing custom theme in place', () =>
        Effect.gen(function* () {
            const uiThemeService = yield* UiThemeService;
            const uiThemeRepository = yield* UiThemeRepository;

            const customThemeId = yield* editLightPreset;
            const editedAgainId = yield* uiThemeService.updatePalette({ customThemeId }, { scales: { radius: 0.5 } }, ThemeModeEnum.LIGHT);
            const themes = yield* uiThemeRepository.findAll;
            const theme = yield* uiThemeRepository.findById(customThemeId);

            expect(editedAgainId).toBe(customThemeId);
            expect(themes).toHaveLength(1);
            expect(decodeStoredPalette(theme?.palette, ThemePresetEnum.DEFAULT_LIGHT, ThemeModeEnum.LIGHT)).toMatchObject({
                scales: { radius: 0.5 }
            });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('resets a custom theme to its base preset', () =>
        Effect.gen(function* () {
            const uiThemeService = yield* UiThemeService;
            const uiThemeRepository = yield* UiThemeRepository;

            const customThemeId = yield* editLightPreset;
            yield* uiThemeService.resetToBase(customThemeId);
            const theme = yield* uiThemeRepository.findById(customThemeId);

            expect(
                decodeStoredPalette(theme?.palette, ThemePresetEnum.DEFAULT_LIGHT, ThemeModeEnum.LIGHT).roles[ColorRoleEnum.ACCENT]
            ).toEqual(decodeStoredPalette('{}', ThemePresetEnum.DEFAULT_LIGHT, ThemeModeEnum.LIGHT).roles[ColorRoleEnum.ACCENT]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('renames and duplicates without changing the selection', () =>
        Effect.gen(function* () {
            const uiThemeService = yield* UiThemeService;
            const uiThemeRepository = yield* UiThemeRepository;

            const customThemeId = yield* editLightPreset;
            yield* uiThemeService.rename(customThemeId, 'Ocean');
            const copyId = yield* uiThemeService.duplicate(customThemeId);
            const copy = yield* uiThemeRepository.findById(copyId);

            expect(copyId).not.toBe(customThemeId);
            expect(copy).toMatchObject({ name: 'Ocean (copy)', mode: ThemeModeEnum.LIGHT, basePresetKey: ThemePresetEnum.DEFAULT_LIGHT });
            expect(yield* selectedSettings).toMatchObject({ activeCustomThemeId: customThemeId });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('selects the base preset when the active custom theme is deleted', () =>
        Effect.gen(function* () {
            const uiThemeService = yield* UiThemeService;
            const uiThemeRepository = yield* UiThemeRepository;

            const customThemeId = yield* uiThemeService.updatePalette(
                { presetKey: ThemePresetEnum.DEFAULT_SYSTEM },
                ACCENT_PATCH,
                ThemeModeEnum.LIGHT
            );
            yield* uiThemeService.delete(customThemeId);

            expect(yield* uiThemeRepository.findById(customThemeId)).toBeNull();
            expect(yield* selectedSettings).toMatchObject({ activeThemeKey: ThemePresetEnum.DEFAULT_SYSTEM, activeCustomThemeId: null });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps the selection when an inactive custom theme is deleted', () =>
        Effect.gen(function* () {
            const uiThemeService = yield* UiThemeService;

            const firstId = yield* uiThemeService.updatePalette(
                { presetKey: ThemePresetEnum.DEFAULT_LIGHT },
                ACCENT_PATCH,
                ThemeModeEnum.LIGHT
            );
            const secondId = yield* uiThemeService.updatePalette(
                { presetKey: ThemePresetEnum.DEFAULT_DARK },
                ACCENT_PATCH,
                ThemeModeEnum.DARK
            );
            yield* uiThemeService.delete(firstId);

            expect(yield* selectedSettings).toMatchObject({ activeCustomThemeId: secondId });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('treats deleting a missing custom theme as a no-op', () =>
        Effect.gen(function* () {
            const uiThemeService = yield* UiThemeService;

            yield* uiThemeService.delete(9999);

            expect(yield* selectedSettings).toMatchObject({ activeCustomThemeId: null });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('fails updatePalette on a missing custom theme with a typed error', () =>
        Effect.gen(function* () {
            const uiThemeService = yield* UiThemeService;

            const error = yield* Effect.flip(uiThemeService.updatePalette({ customThemeId: 9999 }, ACCENT_PATCH, ThemeModeEnum.LIGHT));

            expect(error).toBeInstanceOf(UiThemeNotFoundError);
            expect(error).toMatchObject({ customThemeId: 9999 });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('creates a readable random theme and selects it', () =>
        Effect.gen(function* () {
            const uiThemeService = yield* UiThemeService;
            const uiThemeRepository = yield* UiThemeRepository;

            const customThemeId = yield* uiThemeService.createRandom('Random theme');
            const theme = yield* uiThemeRepository.findById(customThemeId);
            const settings = yield* selectedSettings;
            const palette = decodeStoredPalette(
                theme?.palette,
                theme?.basePresetKey ?? ThemePresetEnum.DEFAULT_LIGHT,
                theme?.mode ?? ThemeModeEnum.LIGHT
            );

            expect(theme).toMatchObject({ name: 'Random theme' });
            expect([ThemePresetEnum.DEFAULT_LIGHT, ThemePresetEnum.DEFAULT_DARK]).toContain(settings.activeThemeKey);
            expect(settings.activeCustomThemeId).toBe(customThemeId);

            for (const role of [ColorRoleEnum.TEXT, ColorRoleEnum.TEXT_SECONDARY]) {
                expect(contrastRatio(palette.roles[role], palette.roles[ColorRoleEnum.BACKGROUND])).toBeGreaterThanOrEqual(4.5);
            }
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('creates a distinct theme on every random call', () =>
        Effect.gen(function* () {
            const uiThemeService = yield* UiThemeService;
            const uiThemeRepository = yield* UiThemeRepository;

            const firstId = yield* uiThemeService.createRandom('Random theme');
            const secondId = yield* uiThemeService.createRandom('Random theme');
            const first = yield* uiThemeRepository.findById(firstId);
            const second = yield* uiThemeRepository.findById(secondId);

            expect(secondId).not.toBe(firstId);
            expect(second?.palette).not.toEqual(first?.palette);
            expect(yield* selectedSettings).toMatchObject({ activeCustomThemeId: secondId });
        }).pipe(Effect.provide(TestLayer))
    );
});
