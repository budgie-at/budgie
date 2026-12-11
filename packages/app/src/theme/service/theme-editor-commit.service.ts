import { SettingsRepository, UiThemeService } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Semaphore from 'effect/Semaphore';

import { isDefined } from '@rnw-community/shared';

import type { ThemeModeEnum, ThemePalettePatchInterface, ThemeSelectionType } from '@budgie/contracts';

export class ThemeEditorCommitService extends Context.Service<ThemeEditorCommitService>()('@budgie/app/ThemeEditorCommitService', {
    make: Effect.gen(function* () {
        const settingsRepository = yield* SettingsRepository;
        const uiThemeService = yield* UiThemeService;
        const semaphore = yield* Semaphore.make(1);

        return {
            commit: Effect.fn('ThemeEditorCommitService.commit')(function* (patch: ThemePalettePatchInterface, currentMode: ThemeModeEnum) {
                return yield* semaphore.withPermit(
                    Effect.gen(function* () {
                        const { activeThemeKey, activeCustomThemeId } = yield* settingsRepository.getSettings();
                        const selection: ThemeSelectionType = isDefined(activeCustomThemeId)
                            ? { customThemeId: activeCustomThemeId }
                            : { presetKey: activeThemeKey };

                        return yield* uiThemeService.updatePalette(selection, patch, currentMode);
                    })
                );
            }),
            resetToBase: Effect.fn('ThemeEditorCommitService.resetToBase')(function* () {
                yield* semaphore.withPermit(
                    Effect.gen(function* () {
                        const { activeCustomThemeId } = yield* settingsRepository.getSettings();

                        if (isDefined(activeCustomThemeId)) {
                            yield* uiThemeService.resetToBase(activeCustomThemeId);
                        }
                    })
                );
            })
        };
    })
}) {
    static readonly layer = Layer.effect(ThemeEditorCommitService, ThemeEditorCommitService.make).pipe(
        Layer.provide([SettingsRepository.layer, UiThemeService.layer])
    );
}
