import {
    DEFAULT_SETTINGS,
    SettingsEntityTable,
    SettingsRepository,
    UiThemeEntityTable,
    UiThemeRepository,
    resolveActiveTheme
} from '@budgie/contracts';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { databaseQueryAtom } from '../../@generic/utils/database-query-atom.util';

export const activeThemeResultAtom = databaseQueryAtom(
    [SettingsEntityTable, UiThemeEntityTable],
    Effect.gen(function* () {
        const settingsRepository = yield* SettingsRepository;
        const uiThemeRepository = yield* UiThemeRepository;
        const settings = (yield* settingsRepository.find) ?? DEFAULT_SETTINGS;
        const customTheme = isDefined(settings.activeCustomThemeId)
            ? yield* uiThemeRepository.findById(settings.activeCustomThemeId)
            : null;

        return resolveActiveTheme(settings, customTheme);
    })
);
