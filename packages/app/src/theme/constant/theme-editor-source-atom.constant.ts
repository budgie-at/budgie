import { SettingsEntityTable, SettingsRepository, UiThemeEntityTable, UiThemeRepository } from '@budgie/contracts';
import * as Effect from 'effect/Effect';
import * as Atom from 'effect/reactivity/Atom';

import { isDefined } from '@rnw-community/shared';

import { databaseQueryAtom } from '../../@generic/utils/database-query-atom.util';
import { resolveThemeEditorSource } from '../utils/resolve-theme-editor-source.util';

import type { ThemeModeEnum } from '@budgie/contracts';

export const themeEditorSourceAtom = Atom.family((currentMode: ThemeModeEnum) =>
    databaseQueryAtom(
        [SettingsEntityTable, UiThemeEntityTable],
        Effect.gen(function* () {
            const settingsRepository = yield* SettingsRepository;
            const uiThemeRepository = yield* UiThemeRepository;
            const { activeThemeKey, activeCustomThemeId } = yield* settingsRepository.getSettings();
            const customTheme = isDefined(activeCustomThemeId) ? yield* uiThemeRepository.findById(activeCustomThemeId) : null;

            return resolveThemeEditorSource(activeThemeKey, customTheme, currentMode);
        })
    )
);
