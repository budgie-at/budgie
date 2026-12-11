import { LanguageEnum } from '@budgie/contracts';
import { shouldPolyfill as shouldPolyfillPluralRules } from '@formatjs/intl-pluralrules/should-polyfill.js';
import { shouldPolyfill as shouldPolyfillRelativeTimeFormat } from '@formatjs/intl-relativetimeformat/should-polyfill.js';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { NativeCallError } from '../error/native-call.error';

const pluralRulesLocaleLoaders: Record<LanguageEnum, () => Promise<unknown>> = {
    [LanguageEnum.DE]: () => import('@formatjs/intl-pluralrules/locale-data/de.js'),
    [LanguageEnum.EN]: () => import('@formatjs/intl-pluralrules/locale-data/en.js'),
    [LanguageEnum.ES]: () => import('@formatjs/intl-pluralrules/locale-data/es.js'),
    [LanguageEnum.FR]: () => import('@formatjs/intl-pluralrules/locale-data/fr.js'),
    [LanguageEnum.UK]: () => import('@formatjs/intl-pluralrules/locale-data/uk.js')
};

const relativeTimeLocaleLoaders: Record<LanguageEnum, () => Promise<unknown>> = {
    [LanguageEnum.DE]: () => import('@formatjs/intl-relativetimeformat/locale-data/de.js'),
    [LanguageEnum.EN]: () => import('@formatjs/intl-relativetimeformat/locale-data/en.js'),
    [LanguageEnum.ES]: () => import('@formatjs/intl-relativetimeformat/locale-data/es.js'),
    [LanguageEnum.FR]: () => import('@formatjs/intl-relativetimeformat/locale-data/fr.js'),
    [LanguageEnum.UK]: () => import('@formatjs/intl-relativetimeformat/locale-data/uk.js')
};

const loadModule = (loader: () => Promise<unknown>) => Effect.tryPromise({ try: loader, catch: cause => NativeCallError.make({ cause }) });

const ensurePolyfillForLocale = (
    shouldPolyfill: (locale?: string) => string | undefined,
    loadPolyfill: () => Promise<unknown>,
    localeLoaders: Record<LanguageEnum, () => Promise<unknown>>,
    language: LanguageEnum
): Effect.Effect<void, NativeCallError> => {
    if (!isDefined(shouldPolyfill(language))) {
        return Effect.void;
    }

    return loadModule(loadPolyfill).pipe(
        Effect.andThen(() =>
            Effect.all(
                [
                    loadModule(localeLoaders[language]),
                    language !== LanguageEnum.EN && isDefined(shouldPolyfill(LanguageEnum.EN))
                        ? loadModule(localeLoaders[LanguageEnum.EN])
                        : Effect.void
                ],
                { concurrency: 'unbounded', discard: true }
            )
        )
    );
};

export const needsIntlPolyfill = (language: LanguageEnum): boolean =>
    isDefined(shouldPolyfillPluralRules(language)) || isDefined(shouldPolyfillRelativeTimeFormat(language));

export const ensureIntlLocalePolyfills = (language: LanguageEnum) =>
    Effect.all(
        [
            ensurePolyfillForLocale(
                shouldPolyfillPluralRules,
                () => import('@formatjs/intl-pluralrules/polyfill-force.js'),
                pluralRulesLocaleLoaders,
                language
            ),
            ensurePolyfillForLocale(
                shouldPolyfillRelativeTimeFormat,
                () => import('@formatjs/intl-relativetimeformat/polyfill-force.js'),
                relativeTimeLocaleLoaders,
                language
            )
        ],
        { concurrency: 'unbounded', discard: true }
    );
