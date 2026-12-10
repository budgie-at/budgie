import {
    ColorRoleEnum,
    SettingsRepository,
    ThemeModeEnum,
    ThemePresetEnum,
    UiThemeRepository,
    UiThemeService,
    decodeStoredPalette,
    rgb
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { TestLayer } from '../../harness';

const RED = rgb(255, 0, 0);
const GREEN = rgb(0, 255, 0);
const { LIGHT } = ThemeModeEnum;
const BASE = ThemePresetEnum.DEFAULT_LIGHT;

const selectedSettings = Effect.flatMap(SettingsRepository, settingsRepository => settingsRepository.getSettings());

describe('settings/ui-theme restore', () => {
    it.effect('deletes the copy a preset edit created and reselects the preset', () =>
        Effect.gen(function* () {
            const service = yield* UiThemeService;
            const themeRepository = yield* UiThemeRepository;

            yield* service.select({ presetKey: BASE });

            const createdId = yield* service.updatePalette({ presetKey: BASE }, { roles: { [ColorRoleEnum.ACCENT]: RED } }, LIGHT);

            expect((yield* selectedSettings).activeCustomThemeId).toBe(createdId);

            yield* service.restore({
                previousSelection: { presetKey: BASE },
                previousPalette: decodeStoredPalette({}, BASE, LIGHT),
                createdCustomThemeId: createdId
            });

            const after = yield* selectedSettings;

            expect(after.activeThemeKey).toBe(BASE);
            expect(after.activeCustomThemeId).toBeNull();
            expect((yield* themeRepository.findById(createdId)) ?? null).toBeNull();
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('puts an edited custom theme back to the previous palette and keeps it selected', () =>
        Effect.gen(function* () {
            const service = yield* UiThemeService;
            const themeRepository = yield* UiThemeRepository;
            const customThemeId = yield* service.updatePalette({ presetKey: BASE }, { roles: { [ColorRoleEnum.ACCENT]: RED } }, LIGHT);
            const stored = yield* themeRepository.findById(customThemeId);
            const previousPalette = decodeStoredPalette(stored?.palette, BASE, LIGHT);

            yield* service.updatePalette(
                { customThemeId },
                { roles: { [ColorRoleEnum.ACCENT]: GREEN }, scales: { radius: 1.6 }, overrides: { 'default-fill': GREEN } },
                LIGHT
            );
            yield* service.restore({ previousSelection: { customThemeId }, previousPalette, createdCustomThemeId: null });

            const restored = yield* themeRepository.findById(customThemeId);

            expect(decodeStoredPalette(restored?.palette, BASE, LIGHT)).toEqual(previousPalette);
            expect((yield* selectedSettings).activeCustomThemeId).toBe(customThemeId);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('drops the copy and reselects the previous custom theme', () =>
        Effect.gen(function* () {
            const service = yield* UiThemeService;
            const themeRepository = yield* UiThemeRepository;
            const previousId = yield* service.updatePalette({ presetKey: BASE }, { roles: { [ColorRoleEnum.ACCENT]: RED } }, LIGHT);
            const stored = yield* themeRepository.findById(previousId);
            const previousPalette = decodeStoredPalette(stored?.palette, BASE, LIGHT);
            const copyId = yield* service.updatePalette(
                { presetKey: ThemePresetEnum.DEFAULT_DARK },
                { roles: { [ColorRoleEnum.ACCENT]: GREEN } },
                ThemeModeEnum.DARK
            );

            yield* service.restore({ previousSelection: { customThemeId: previousId }, previousPalette, createdCustomThemeId: copyId });

            expect((yield* selectedSettings).activeCustomThemeId).toBe(previousId);
            expect((yield* themeRepository.findById(copyId)) ?? null).toBeNull();
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('does nothing harmful when the previous custom theme was deleted in the meantime', () =>
        Effect.gen(function* () {
            const service = yield* UiThemeService;
            const customThemeId = yield* service.updatePalette({ presetKey: BASE }, { roles: { [ColorRoleEnum.ACCENT]: RED } }, LIGHT);

            yield* service.delete(customThemeId);
            yield* service.restore({
                previousSelection: { customThemeId },
                previousPalette: decodeStoredPalette({}, BASE, LIGHT),
                createdCustomThemeId: null
            });
        }).pipe(Effect.provide(TestLayer))
    );
});
