import { vi } from 'bun:test';

import { LanguageEnum } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import { i18n } from '@lingui/core';
import * as Effect from 'effect/Effect';

const loaderCounts = vi.hoisted(() => ({ fr: 0, uk: 0 }));

vi.mock('expo-localization', () => ({ getLocales: () => [{ languageCode: 'en' }] }));
vi.mock('../src/i18n/locales/en/messages', () => ({ messages: { greeting: ['Hello'] } }));
vi.mock('../src/i18n/locales/fr/messages', () => {
    loaderCounts.fr += 1;

    return { messages: { greeting: ['Bonjour'] } };
});
vi.mock('../src/i18n/locales/uk/messages', () => {
    loaderCounts.uk += 1;

    return { messages: { greeting: ['Привіт'] } };
});

import { i18nEnsureLanguageActivated, isLanguageLoaded } from '../src/i18n/utils/i18n.util';

describe('i18n language loading cache', () => {
    it.effect('marks English as preloaded and caches newly loaded languages across activations', () =>
        Effect.gen(function* () {
            expect(isLanguageLoaded(LanguageEnum.EN)).toBe(true);
            expect(isLanguageLoaded(LanguageEnum.UK)).toBe(false);
            expect(i18n.locale).toBe(LanguageEnum.EN);

            yield* i18nEnsureLanguageActivated(LanguageEnum.EN);
            expect(i18n.locale).toBe(LanguageEnum.EN);

            yield* i18nEnsureLanguageActivated(LanguageEnum.UK);
            expect(isLanguageLoaded(LanguageEnum.UK)).toBe(true);
            expect(i18n.locale).toBe(LanguageEnum.UK);
            expect(loaderCounts.uk).toBe(1);

            yield* i18nEnsureLanguageActivated(LanguageEnum.EN);
            expect(i18n.locale).toBe(LanguageEnum.EN);

            yield* i18nEnsureLanguageActivated(LanguageEnum.UK);
            expect(i18n.locale).toBe(LanguageEnum.UK);
            expect(loaderCounts.uk).toBe(1);
        })
    );
});
