import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Equal from 'effect/Equal';
import * as Layer from 'effect/Layer';
import * as Random from 'effect/Random';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { Db } from '../../@generic/service/db.service';
import { SettingsRepository } from '../../settings/repository/settings.repository';
import { THEME_PRESET_NAMES } from '../../theme/constant/theme-preset-names.constant';
import { ThemeModeEnum } from '../../theme/enum/theme-mode.enum';
import { ThemePresetEnum } from '../../theme/enum/theme-preset.enum';
import { applyPalettePatch } from '../../theme/utils/apply-palette-patch.util';
import { buildThemeRestorePatch } from '../../theme/utils/build-theme-restore-patch.util';
import { clampThemeScales } from '../../theme/utils/clamp-theme-scales.util';
import { decodeStoredPalette } from '../../theme/utils/decode-stored-palette.util';
import { encodeStoredPalette } from '../../theme/utils/encode-stored-palette.util';
import { generatePaletteFromAccent } from '../../theme/utils/generate-palette-from-accent.util';
import { oklchToRgb } from '../../theme/utils/oklch-to-rgb.util';
import { repairContrast } from '../../theme/utils/repair-contrast.util';
import { resolvePresetMode } from '../../theme/utils/resolve-preset-mode.util';
import { resolvePresetPalette } from '../../theme/utils/resolve-preset-palette.util';
import { UiThemeNotFoundError } from '../error/ui-theme-not-found.error';
import { UiThemeRepository } from '../repository/ui-theme.repository';
import { isCustomThemeSelection } from '../type-guard/is-custom-theme-selection.type-guard';

import type { ThemePalettePatchInterface } from '../../theme/interface/theme-palette-patch.interface';
import type { ThemeUndoInterface } from '../../theme/interface/theme-undo.interface';
import type { ThemeSelectionType } from '../type/theme-selection.type';

export class UiThemeService extends Context.Service<UiThemeService>()('@budgie/contracts/UiThemeService', {
    make: Effect.gen(function* () {
        const uiThemeRepository = yield* UiThemeRepository;
        const settingsRepository = yield* SettingsRepository;

        const requireTheme = Effect.fnUntraced(function* (customThemeId: number) {
            const theme = yield* uiThemeRepository.findById(customThemeId);

            if (!isDefined(theme)) {
                return yield* UiThemeNotFoundError.make({ customThemeId });
            }

            return theme;
        });

        const select = Effect.fn('UiThemeService.select')(function* (selection: ThemeSelectionType) {
            if (isCustomThemeSelection(selection)) {
                const theme = yield* requireTheme(selection.customThemeId);

                yield* settingsRepository.update({ activeThemeKey: theme.basePresetKey, activeCustomThemeId: theme.id });

                return;
            }

            yield* settingsRepository.update({ activeThemeKey: selection.presetKey, activeCustomThemeId: null });
        });

        const updatePalette = Effect.fn('UiThemeService.updatePalette')(function* (
            selection: ThemeSelectionType,
            patch: ThemePalettePatchInterface,
            currentMode: ThemeModeEnum
        ) {
            return yield* Db.transaction(
                Effect.gen(function* () {
                    if (isCustomThemeSelection(selection)) {
                        const theme = yield* requireTheme(selection.customThemeId);
                        const palette = decodeStoredPalette(theme.palette, theme.basePresetKey, theme.mode);

                        yield* uiThemeRepository.update(theme.id, { palette: encodeStoredPalette(applyPalettePatch(palette, patch)) });

                        return theme.id;
                    }

                    const mode = resolvePresetMode(selection.presetKey, currentMode);
                    const palette = applyPalettePatch(resolvePresetPalette(selection.presetKey, mode), patch);
                    const created = yield* uiThemeRepository.create({
                        name: `${THEME_PRESET_NAMES[selection.presetKey]} (edited)`,
                        basePresetKey: selection.presetKey,
                        mode,
                        palette: encodeStoredPalette(palette)
                    });

                    yield* select({ customThemeId: created.id });

                    return created.id;
                })
            );
        });

        const randomRanges = {
            chroma: { minimum: 0.12, maximum: 0.2 },
            lightLightness: { minimum: 0.55, maximum: 0.65 },
            darkLightness: { minimum: 0.68, maximum: 0.78 },
            radius: { minimum: 0.5, maximum: 1.5 }
        } as const;

        const generateRandomTheme = Effect.gen(function* () {
            const isLight = yield* Random.nextBoolean;
            const presetKey = isLight ? ThemePresetEnum.DEFAULT_LIGHT : ThemePresetEnum.DEFAULT_DARK;
            const mode = isLight ? ThemeModeEnum.LIGHT : ThemeModeEnum.DARK;
            const base = resolvePresetPalette(presetKey, mode);
            const hue = yield* Random.nextBetween(0, 360);
            const chroma = yield* Random.nextBetween(randomRanges.chroma.minimum, randomRanges.chroma.maximum);
            const lightness = yield* Random.nextBetween(
                isLight ? randomRanges.lightLightness.minimum : randomRanges.darkLightness.minimum,
                isLight ? randomRanges.lightLightness.maximum : randomRanges.darkLightness.maximum
            );
            const radius = yield* Random.nextBetween(randomRanges.radius.minimum, randomRanges.radius.maximum);
            const generated = generatePaletteFromAccent(base, oklchToRgb({ lightness, chroma, hue }));
            const palette = yield* repairContrast({ ...generated, scales: clampThemeScales({ ...base.scales, radius }) });

            return { presetKey, mode, palette };
        });

        const createRandom = Effect.fn('UiThemeService.createRandom')(function* (name: string) {
            const { presetKey, mode, palette } = yield* generateRandomTheme.pipe(Effect.retry({ times: 5 }));

            return yield* Db.transaction(
                Effect.gen(function* () {
                    const created = yield* uiThemeRepository.create({
                        name,
                        basePresetKey: presetKey,
                        mode,
                        palette: encodeStoredPalette(palette)
                    });

                    yield* select({ customThemeId: created.id });

                    return created.id;
                })
            );
        });

        const resetToBase = Effect.fn('UiThemeService.resetToBase')(function* (customThemeId: number) {
            const theme = yield* requireTheme(customThemeId);

            yield* uiThemeRepository.update(theme.id, {
                palette: encodeStoredPalette(resolvePresetPalette(theme.basePresetKey, theme.mode))
            });
        });

        const duplicate = Effect.fn('UiThemeService.duplicate')(function* (customThemeId: number) {
            const theme = yield* requireTheme(customThemeId);
            const created = yield* uiThemeRepository.create({
                name: `${theme.name} (copy)`,
                basePresetKey: theme.basePresetKey,
                mode: theme.mode,
                palette: theme.palette
            });

            return created.id;
        });

        const remove = Effect.fn('UiThemeService.remove')(function* (customThemeId: number) {
            yield* Db.transaction(
                Effect.gen(function* () {
                    const theme = yield* uiThemeRepository.findById(customThemeId);

                    if (!isDefined(theme)) {
                        return;
                    }

                    const settings = yield* settingsRepository.getSettings();

                    if (settings.activeCustomThemeId === theme.id) {
                        yield* settingsRepository.update({ activeThemeKey: theme.basePresetKey, activeCustomThemeId: null });
                    }

                    yield* uiThemeRepository.delete(theme.id);
                })
            );
        });

        const restore = Effect.fn('UiThemeService.restore')(function* (undo: ThemeUndoInterface) {
            return yield* Db.transaction(
                Effect.gen(function* () {
                    const settings = yield* settingsRepository.getSettings();
                    const activeTheme = isPositiveNumber(settings.activeCustomThemeId)
                        ? yield* uiThemeRepository.findById(settings.activeCustomThemeId)
                        : null;
                    const isUntouched = isDefined(activeTheme)
                        ? Equal.equals(undo.appliedSelection, { customThemeId: activeTheme.id }) &&
                          Equal.equals(
                              undo.appliedPalette,
                              decodeStoredPalette(activeTheme.palette, activeTheme.basePresetKey, activeTheme.mode)
                          )
                        : Equal.equals(undo.appliedSelection, { presetKey: settings.activeThemeKey });

                    if (!isUntouched) {
                        return false;
                    }

                    for (const createdId of undo.createdCustomThemeIds) {
                        yield* remove(createdId);
                    }

                    if (!isCustomThemeSelection(undo.previousSelection)) {
                        yield* select(undo.previousSelection);

                        return true;
                    }

                    const customTheme = yield* uiThemeRepository.findById(undo.previousSelection.customThemeId);

                    if (!isDefined(customTheme)) {
                        return true;
                    }

                    yield* updatePalette(
                        undo.previousSelection,
                        buildThemeRestorePatch(
                            decodeStoredPalette(customTheme.palette, customTheme.basePresetKey, customTheme.mode),
                            undo.previousPalette
                        ),
                        customTheme.mode
                    );
                    yield* select(undo.previousSelection);

                    return true;
                })
            );
        });

        return {
            select,
            updatePalette,
            createRandom,
            resetToBase,
            rename: (customThemeId: number, name: string) => uiThemeRepository.update(customThemeId, { name }).pipe(Effect.asVoid),
            duplicate,
            delete: remove,
            restore
        };
    })
}) {
    static readonly layer = Layer.effect(UiThemeService, UiThemeService.make).pipe(
        Layer.provide([UiThemeRepository.layer, SettingsRepository.layer])
    );
}
