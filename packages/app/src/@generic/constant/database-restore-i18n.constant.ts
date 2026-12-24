import { LanguageEnum } from '@budgie/contracts';
import { setupI18n } from '@lingui/core';
import * as Effect from 'effect/Effect';
import * as Atom from 'effect/reactivity/Atom';

import { messages as enMessages } from '../../i18n/locales/en/messages';
import { i18nGetOSLocale, i18nLoadLanguageMessages } from '../../i18n/utils/i18n.util';

import { appAtomRegistry } from './app-atom-registry.constant';

export const databaseRestoreI18nAtom = Atom.keepAlive(
    Atom.make(() => setupI18n({ locale: LanguageEnum.EN, messages: { [LanguageEnum.EN]: enMessages } }))
);

export const databaseRestoreLanguageAtom = Atom.make(
    Effect.gen(function* () {
        const restoreI18n = appAtomRegistry.get(databaseRestoreI18nAtom);
        const language = i18nGetOSLocale();
        const languageMessages = yield* i18nLoadLanguageMessages(language);

        restoreI18n.load(language, languageMessages);
        restoreI18n.activate(language);
    }).pipe(Effect.ignore)
);
