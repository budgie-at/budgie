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

            const created = yield* themeRepository.findById(createdId);

            expect(
                yield* service.restore({
                    previousSelection: { presetKey: BASE },
                    previousPalette: decodeStoredPalette({}, BASE, LIGHT),
                    createdCustomThemeIds: [createdId],
                    appliedSelection: { customThemeId: createdId },
                    appliedPalette: decodeStoredPalette(created?.palette, BASE, LIGHT)
                })
            ).toBe(true);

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
            const edited = yield* themeRepository.findById(customThemeId);

            expect(
                yield* service.restore({
                    previousSelection: { customThemeId },
                    previousPalette,
                    createdCustomThemeIds: [],
                    appliedSelection: { customThemeId },
                    appliedPalette: decodeStoredPalette(edited?.palette, BASE, LIGHT)
                })
            ).toBe(true);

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

            const copy = yield* themeRepository.findById(copyId);

            expect(
                yield* service.restore({
                    previousSelection: { customThemeId: previousId },
                    previousPalette,
                    createdCustomThemeIds: [copyId],
                    appliedSelection: { customThemeId: copyId },
                    appliedPalette: decodeStoredPalette(copy?.palette, ThemePresetEnum.DEFAULT_DARK, ThemeModeEnum.DARK)
                })
            ).toBe(true);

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
                createdCustomThemeIds: [],
                appliedSelection: { presetKey: BASE },
                appliedPalette: decodeStoredPalette({}, BASE, LIGHT)
            });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('removes every copy of several calls and restores the original', () =>
        Effect.gen(function* () {
            const service = yield* UiThemeService;
            const themeRepository = yield* UiThemeRepository;

            yield* service.select({ presetKey: BASE });

            const firstId = yield* service.updatePalette({ presetKey: BASE }, { roles: { [ColorRoleEnum.ACCENT]: RED } }, LIGHT);

            yield* service.select({ presetKey: ThemePresetEnum.DEFAULT_DARK });

            const secondId = yield* service.updatePalette(
                { presetKey: ThemePresetEnum.DEFAULT_DARK },
                { roles: { [ColorRoleEnum.ACCENT]: GREEN } },
                ThemeModeEnum.DARK
            );
            const second = yield* themeRepository.findById(secondId);

            expect(
                yield* service.restore({
                    previousSelection: { presetKey: BASE },
                    previousPalette: decodeStoredPalette({}, BASE, LIGHT),
                    createdCustomThemeIds: [firstId, secondId],
                    appliedSelection: { customThemeId: secondId },
                    appliedPalette: decodeStoredPalette(second?.palette, ThemePresetEnum.DEFAULT_DARK, ThemeModeEnum.DARK)
                })
            ).toBe(true);
            expect((yield* selectedSettings).activeThemeKey).toBe(BASE);
            expect((yield* themeRepository.findById(firstId)) ?? null).toBeNull();
            expect((yield* themeRepository.findById(secondId)) ?? null).toBeNull();
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('does nothing when the applied theme was edited or replaced afterwards', () =>
        Effect.gen(function* () {
            const service = yield* UiThemeService;
            const themeRepository = yield* UiThemeRepository;
            const createdId = yield* service.updatePalette({ presetKey: BASE }, { roles: { [ColorRoleEnum.ACCENT]: RED } }, LIGHT);
            const created = yield* themeRepository.findById(createdId);
            const appliedPalette = decodeStoredPalette(created?.palette, BASE, LIGHT);
            const undo = {
                previousSelection: { presetKey: BASE },
                previousPalette: decodeStoredPalette({}, BASE, LIGHT),
                createdCustomThemeIds: [createdId],
                appliedSelection: { customThemeId: createdId },
                appliedPalette
            };

            yield* service.updatePalette({ customThemeId: createdId }, { roles: { [ColorRoleEnum.ACCENT]: GREEN } }, LIGHT);

            expect(yield* service.restore(undo)).toBe(false);
            expect((yield* selectedSettings).activeCustomThemeId).toBe(createdId);
            expect((yield* themeRepository.findById(createdId)) ?? null).not.toBeNull();

            yield* service.select({ presetKey: ThemePresetEnum.DEFAULT_DARK });

            expect(yield* service.restore(undo)).toBe(false);
            expect((yield* selectedSettings).activeThemeKey).toBe(ThemePresetEnum.DEFAULT_DARK);
        }).pipe(Effect.provide(TestLayer))
    );
});
