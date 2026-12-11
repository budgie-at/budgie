import { selectActivePalette, SettingsRepository, UiThemeRepository } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isPositiveNumber } from '@rnw-community/shared';

import { FinanceChatSystemMode } from './finance-chat-system-mode.service';

export class FinanceThemeReader extends Context.Service<FinanceThemeReader>()('@budgie/finance-chat/FinanceThemeReader', {
    make: Effect.gen(function* () {
        const settingsRepository = yield* SettingsRepository;
        const themeRepository = yield* UiThemeRepository;
        const readSystemMode = yield* FinanceChatSystemMode;

        return {
            read: Effect.fn('FinanceThemeReader.read')(function* () {
                const settings = yield* settingsRepository.getSettings();
                const systemMode = yield* readSystemMode;
                const customTheme = isPositiveNumber(settings.activeCustomThemeId)
                    ? yield* themeRepository.findById(settings.activeCustomThemeId)
                    : null;

                return { systemMode, active: selectActivePalette(settings.activeThemeKey, customTheme ?? null, systemMode) };
            })
        };
    })
}) {
    static readonly layer = Layer.effect(FinanceThemeReader, FinanceThemeReader.make).pipe(
        Layer.provide([SettingsRepository.layer, UiThemeRepository.layer])
    );
}
