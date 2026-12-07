import { LanguageEnum } from '@budgie/contracts';
import { setupI18n } from '@lingui/core';
import * as Effect from 'effect/Effect';
import * as Atom from 'effect/reactivity/Atom';

import { messages as enMessages } from '../../i18n/locales/en/messages';
import { i18nGetOSLocale, i18nLoadLanguageMessages } from '../../i18n/utils/i18n.util';

export const DATABASE_RESTORE_I18N = setupI18n({ locale: LanguageEnum.EN, messages: { [LanguageEnum.EN]: enMessages } });

export const databaseRestoreLanguageAtom = Atom.make(
    Effect.gen(function* () {
        const language = i18nGetOSLocale();
        const languageMessages = yield* i18nLoadLanguageMessages(language);

        DATABASE_RESTORE_I18N.load(language, languageMessages);
        DATABASE_RESTORE_I18N.activate(language);
    }).pipe(Effect.ignore)
);
