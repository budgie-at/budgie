import { useAtomValue } from '@effect/atom-react/Hooks';
import { createIntl, createIntlCache } from '@formatjs/intl';
import { i18n } from '@lingui/core';
import { I18nProvider as LinguiProvider } from '@lingui/react';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { ReactNode, useEffect } from 'react';

import { isDefined } from '@rnw-community/shared';

import { activatedLanguageAtom, targetLanguageAtom } from '../constant/activated-language-atom.constant';
import { I18nContext } from '../context/i18n.context';
import { isLanguageLoaded } from '../utils/i18n.util';
import { languageToLocale } from '../utils/language-to-locale.util';

interface Props {
    readonly children: ReactNode;
}

const intlCache = createIntlCache();
let hasMarkedReady = false;

const markI18nReady = () => {
    if (hasMarkedReady) {
        return;
    }

    hasMarkedReady = true;
    performance.mark('budgie:i18n-ready');
};

export const I18nProvider = ({ children }: Props) => {
    const targetLanguage = useAtomValue(targetLanguageAtom);
    const activatedLanguageResult = useAtomValue(activatedLanguageAtom);
    const activatedLanguage = AsyncResult.getOrElse(activatedLanguageResult, () =>
        isLanguageLoaded(targetLanguage) ? targetLanguage : null
    );
    const locale = isDefined(activatedLanguage) ? languageToLocale(activatedLanguage) : null;
    const intl = isDefined(locale) ? createIntl({ locale }, intlCache) : null;
    const value = isDefined(intl) ? { intl } : null;

    useEffect(() => {
        if (isDefined(activatedLanguage)) {
            markI18nReady();
        }
    }, [activatedLanguage]);

    if (!isDefined(value)) {
        return null;
    }

    return (
        <I18nContext.Provider value={value}>
            <LinguiProvider i18n={i18n}>{children}</LinguiProvider>
        </I18nContext.Provider>
    );
};
