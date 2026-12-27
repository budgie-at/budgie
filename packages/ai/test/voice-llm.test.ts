import { CurrencyEnum, LanguageEnum } from '@budgie/contracts';
import { expect, layer } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { ChatInvoker } from '../src/chat/service/chat-invoker.service';
import { VoiceLlmService } from '../src/voice/service/voice-llm.service';

import { TestDbLayer } from './test-context';

const extractUsing = (generate: (text: string) => Effect.Effect<string>, text: string, language: LanguageEnum) =>
    Effect.flatMap(VoiceLlmService, voiceLlmService => voiceLlmService.extractTransactions(text, language)).pipe(
        Effect.provide(
            VoiceLlmService.layer.pipe(
                Layer.provide(
                    Layer.succeed(ChatInvoker, {
                        isReady: Effect.succeed(true),
                        generate: (_systemPrompt: string, prompt: string) => generate(prompt)
                    })
                )
            )
        )
    );

const extractWith = (response: string, text: string, language = LanguageEnum.EN) =>
    extractUsing(() => Effect.succeed(response), text, language);

const extractWithoutModel = (text: string, language: LanguageEnum) =>
    extractUsing(() => Effect.die('model must not be called'), text, language);

const promptFor = (text: string, language: LanguageEnum) =>
    Effect.gen(function* () {
        const prompts: string[] = [];

        yield* extractUsing(
            prompt =>
                Effect.sync(() => {
                    prompts.push(prompt);

                    return '[{"description":"model","amount":1,"currency":null}]';
                }),
            text,
            language
        );

        return prompts;
    });

const SPOKEN_AMOUNTS: readonly (readonly [LanguageEnum, string, string, number, CurrencyEnum | null])[] = [
    [LanguageEnum.UK, 'кава сто гривень', 'кава', 100, CurrencyEnum.UAH],
    [LanguageEnum.UK, 'таксі додому двісті сорок гривень', 'таксі додому', 240, CurrencyEnum.UAH],
    [LanguageEnum.UK, 'бензин тисяча двісті гривень', 'бензин', 1200, CurrencyEnum.UAH],
    [LanguageEnum.EN, 'coffee one hundred euros', 'coffee', 100, CurrencyEnum.EUR],
    [LanguageEnum.EN, 'taxi home two hundred and forty dollars', 'taxi home', 240, CurrencyEnum.USD],
    [LanguageEnum.EN, 'petrol one thousand two hundred euros', 'petrol', 1200, CurrencyEnum.EUR],
    [LanguageEnum.EN, 'petrol twelve hundred', 'petrol', 1200, null],
    [LanguageEnum.EN, 'rent twenty-five thousand three hundred and five', 'rent', 25_305, null],
    [LanguageEnum.DE, 'Kaffee hundert Euro', 'Kaffee', 100, CurrencyEnum.EUR],
    [LanguageEnum.DE, 'Taxi zweihundertvierzig Euro', 'Taxi', 240, CurrencyEnum.EUR],
    [LanguageEnum.DE, 'Benzin tausendzweihundert Euro', 'Benzin', 1200, CurrencyEnum.EUR],
    [LanguageEnum.DE, 'Kino fünfundzwanzig', 'Kino', 25, null],
    [LanguageEnum.DE, 'Miete eintausendundfünf Euro', 'Miete', 1005, CurrencyEnum.EUR],
    [LanguageEnum.DE, 'Miete zweitausendeinhundertundfünf Euro', 'Miete', 2105, CurrencyEnum.EUR],
    [LanguageEnum.DE, 'Miete einundzwanzigtausendsiebenhundert', 'Miete', 21_700, null],
    [LanguageEnum.ES, 'café cien euros', 'café', 100, CurrencyEnum.EUR],
    [LanguageEnum.ES, 'taxi doscientos cuarenta euros', 'taxi', 240, CurrencyEnum.EUR],
    [LanguageEnum.ES, 'gasolina mil doscientos euros', 'gasolina', 1200, CurrencyEnum.EUR],
    [LanguageEnum.ES, 'cine veinticinco', 'cine', 25, null],
    [LanguageEnum.ES, 'cena treinta y cinco dólares', 'cena', 35, CurrencyEnum.USD],
    [LanguageEnum.FR, 'café cent euros', 'café', 100, CurrencyEnum.EUR],
    [LanguageEnum.FR, 'taxi deux cent quarante euros', 'taxi', 240, CurrencyEnum.EUR],
    [LanguageEnum.FR, 'essence mille deux cents euros', 'essence', 1200, CurrencyEnum.EUR],
    [LanguageEnum.FR, 'cinéma soixante-dix', 'cinéma', 70, null],
    [LanguageEnum.FR, 'cinéma soixante et onze', 'cinéma', 71, null],
    [LanguageEnum.FR, 'courses quatre-vingt-dix-neuf euros', 'courses', 99, CurrencyEnum.EUR],
    [LanguageEnum.FR, 'courses quatre-vingts euros', 'courses', 80, CurrencyEnum.EUR],
    [LanguageEnum.FR, 'courses dix-sept euros', 'courses', 17, CurrencyEnum.EUR],
    [LanguageEnum.UK, 'оренда двадцять одна тисяча гривень', 'оренда', 21_000, CurrencyEnum.UAH],
    [LanguageEnum.UK, 'ліки п’ятсот п’ятнадцять', 'ліки', 515, null],
    [LanguageEnum.UK, 'ноутбук 2 тисячі гривень', 'ноутбук', 2000, CurrencyEnum.UAH],
    [LanguageEnum.UK, 'ноутбук 1,5 тисячі', 'ноутбук', 1500, null],
    [LanguageEnum.UK, 'ноутбук 2 тисячі 500', 'ноутбук', 2500, null],
    [LanguageEnum.UK, 'кава п’ять гривень', 'кава', 5, CurrencyEnum.UAH],
    [LanguageEnum.UK, 'два квитки сто гривень', 'два квитки', 100, CurrencyEnum.UAH],
    [LanguageEnum.FR, 'un café vingt euros', 'un café', 20, CurrencyEnum.EUR],
    [LanguageEnum.DE, 'eine Pizza zwölf Euro', 'eine Pizza', 12, CurrencyEnum.EUR],
    [LanguageEnum.EN, 'one ticket fifty dollars', 'one ticket', 50, CurrencyEnum.USD],
    [LanguageEnum.DE, 'Kaffee ein Euro', 'Kaffee', 1, CurrencyEnum.EUR],
    [LanguageEnum.ES, 'café con leche veinte euros', 'café con leche', 20, CurrencyEnum.EUR],
    [LanguageEnum.ES, 'café un euro', 'café', 1, CurrencyEnum.EUR],
    [LanguageEnum.ES, 'cine veintiún euros', 'cine', 21, CurrencyEnum.EUR],
    [LanguageEnum.FR, 'vélo neuf 300 euros', 'vélo neuf', 300, CurrencyEnum.EUR],
    [LanguageEnum.EN, 'once a week cleaning 40', 'once a week cleaning', 40, null],
    [LanguageEnum.EN, 'bonbon 50 cents', 'bonbon cents', 50, null],
    [LanguageEnum.EN, 'rent twenty five hundred dollars', 'rent', 2500, CurrencyEnum.USD],
    [LanguageEnum.EN, 'rent one hundred and five dollars', 'rent', 105, CurrencyEnum.USD],
    [LanguageEnum.EN, 'rent two thousand and five dollars', 'rent', 2005, CurrencyEnum.USD],
    [LanguageEnum.FR, '20 euros pour un café', 'pour un café', 20, CurrencyEnum.EUR],
    [LanguageEnum.DE, 'Media Markt 40 Euro', 'Media Markt', 40, CurrencyEnum.EUR],
    [LanguageEnum.EN, 'Motel One 80 euros', 'Motel One', 80, CurrencyEnum.EUR],
    [LanguageEnum.DE, 'Jahrtausend fünf Euro', 'Jahrtausend', 5, CurrencyEnum.EUR],
    [LanguageEnum.DE, 'Tausendfüßler zwanzig Euro', 'Tausendfüßler', 20, CurrencyEnum.EUR],
    [LanguageEnum.EN, 'second hand chair 15.50', 'second hand chair', 15.5, null],
    [LanguageEnum.EN, 'two coffees and cake 12 dollars', 'cake', 12, CurrencyEnum.USD]
];

const PARTLY_READ_PHRASES: readonly (readonly [LanguageEnum, string])[] = [
    [LanguageEnum.EN, 'coffee twenty and tea five'],
    [LanguageEnum.EN, 'coffee five and taxi twenty'],
    [LanguageEnum.EN, 'coffee three fifty'],
    [LanguageEnum.EN, 'coffee four ninety nine'],
    [LanguageEnum.EN, 'parking two fifty dollars'],
    [LanguageEnum.EN, 'five point five dollars coffee'],
    [LanguageEnum.EN, 'coffee two point fifty'],
    [LanguageEnum.EN, 'coffee five dollars and fifty cents'],
    [LanguageEnum.EN, 'gum fifty cents'],
    [LanguageEnum.EN, 'taxi twenty and a half euros'],
    [LanguageEnum.EN, 'coffee 20 and tea five'],
    [LanguageEnum.EN, 'coffee twenty dollars tea five'],
    [LanguageEnum.EN, 'coffee zero fifty'],
    [LanguageEnum.EN, 'house two million three hundred thousand dollars'],
    [LanguageEnum.UK, 'обід сто гривень кава п’ять'],
    [LanguageEnum.UK, 'оренда півтори тисячі гривень'],
    [LanguageEnum.UK, 'квартира два мільйони триста тисяч гривень'],
    [LanguageEnum.DE, 'Miete anderthalbtausend Euro'],
    [LanguageEnum.DE, 'Miete zweieinhalbtausend Euro'],
    [LanguageEnum.DE, 'Haus zwei Millionen dreihunderttausend Euro'],
    [LanguageEnum.ES, 'casa dos millones trescientos mil euros'],
    [LanguageEnum.FR, 'maison deux millions trois cent mille euros'],
    [LanguageEnum.UK, 'кава двадцять гривень і чай п’ять'],
    [LanguageEnum.UK, 'кава п’ять гривень п’ятдесят копійок'],
    [LanguageEnum.UK, 'таксі двадцять з половиною гривень'],
    [LanguageEnum.DE, 'Kaffee fünf Komma fünf Euro'],
    [LanguageEnum.DE, 'Kaffee drei fünfzig'],
    [LanguageEnum.ES, 'café cuatro con cincuenta'],
    [LanguageEnum.ES, 'café cuatro cincuenta'],
    [LanguageEnum.FR, 'café quatre cinquante'],
    [LanguageEnum.FR, 'café cinq euros et cinquante centimes'],
    [LanguageEnum.EN, 'coffee five dollars and fifty'],
    [LanguageEnum.EN, 'rent twelve hundred and fifty dollars'],
    [LanguageEnum.EN, 'rent one thousand, two hundred dollars'],
    [LanguageEnum.EN, 'iPhone seventeen 800 dollars'],
    [LanguageEnum.UK, 'кава двадцять гривень і п’ятдесят'],
    [LanguageEnum.EN, 'rent two thousand and a hundred and fifty dollars'],
    [LanguageEnum.DE, 'coffee six cents and tea three dollars'],
    [LanguageEnum.DE, 'café once euros cincuenta'],
    [LanguageEnum.EN, 'car ten grand'],
    [LanguageEnum.UK, 'машина десять штук баксів'],
    [LanguageEnum.DE, 'Kaffee eineinhalb Euro'],
    [LanguageEnum.UK, 'кава півтора долари'],
    [LanguageEnum.EN, 'coffee 1.5 thousand 200 dollars']
];

layer(TestDbLayer)('VoiceLlmService', it => {
    it.effect('reads spoken number words into amounts without the model', () =>
        Effect.gen(function* () {
            for (const [language, text, description, amount, currency] of SPOKEN_AMOUNTS) {
                expect(yield* extractWithoutModel(text, language)).toEqual([{ description, amount, currency }]);
            }
        })
    );

    it.effect('hands the model the spoken phrase when only a part of its amounts can be read', () =>
        Effect.gen(function* () {
            for (const [language, text] of PARTLY_READ_PHRASES) {
                expect(yield* promptFor(text, language)).toEqual([text]);
            }
        })
    );

    it.effect('keeps separately listed spoken amounts as separate items', () =>
        Effect.gen(function* () {
            expect(yield* extractWithoutModel('кава сто гривень, таксі двісті', LanguageEnum.UK)).toEqual([
                { description: 'кава', amount: 100, currency: CurrencyEnum.UAH },
                { description: 'таксі', amount: 200, currency: null }
            ]);
        })
    );

    it.effect('does not join two spoken amounts that belong to different items', () =>
        Effect.gen(function* () {
            expect(yield* extractWithoutModel('coffee twenty and five dollars for tea', LanguageEnum.EN)).toEqual([
                { description: 'coffee', amount: 20, currency: null },
                { description: 'for tea', amount: 5, currency: CurrencyEnum.USD }
            ]);
        })
    );

    it.effect('hands the model digits when one segment holds several spoken amounts', () =>
        Effect.gen(function* () {
            expect(yield* promptFor('кава сто гривень таксі двісті', LanguageEnum.UK)).toEqual(['кава 100 гривень таксі 200']);
        })
    );

    it.effect('keeps one item for a phrase without separators and takes its currency from the spoken words', () =>
        Effect.gen(function* () {
            const result = yield* extractWith(
                '[{"description":"coffee","amount":4.5},{"description":"fifty","amount":4.5,"currency":null}]',
                'Coffee four euros fifty'
            );

            expect(result).toEqual([{ description: 'coffee', amount: 4.5, currency: CurrencyEnum.EUR }]);
        })
    );

    it.effect('reads the items behind the role prefix the grammar makes the model write', () =>
        Effect.gen(function* () {
            const result = yield* extractWith(
                'assistant\n\n[{"amount":4.5,"currency":"EUR","description":"coffee"}]',
                'coffee four euros fifty'
            );

            expect(result).toEqual([{ description: 'coffee', amount: 4.5, currency: CurrencyEnum.EUR }]);
        })
    );

    it.effect('drops an item without a positive amount', () =>
        Effect.gen(function* () {
            expect(yield* extractWith('[{"amount":0,"currency":null,"description":"shop"}]', 'went to the shop two times today')).toEqual(
                []
            );
        })
    );

    it.effect('keeps every item and its own currency when the phrase lists several', () =>
        Effect.gen(function* () {
            const result = yield* extractWith(
                '[{"description":"coffee","amount":50,"currency":null},{"description":"taxi","amount":120,"currency":"UAH"}]',
                'coffee fifty and taxi hundred twenty hryvnias'
            );

            expect(result).toEqual([
                { description: 'coffee', amount: 50, currency: null },
                { description: 'taxi', amount: 120, currency: CurrencyEnum.UAH }
            ]);
        })
    );

    it.effect('keeps two items with the same amount when their descriptions are real words', () =>
        Effect.gen(function* () {
            const result = yield* extractWith(
                '[{"description":"coffee","amount":5,"currency":"EUR"},{"description":"muffin","amount":5,"currency":"USD"}]',
                'coffee five euros muffin five dollars'
            );

            expect(result).toEqual([
                { description: 'coffee', amount: 5, currency: CurrencyEnum.EUR },
                { description: 'muffin', amount: 5, currency: CurrencyEnum.USD }
            ]);
        })
    );

    it.effect('keeps both items when one phrase without separators lists two different amounts', () =>
        Effect.gen(function* () {
            const result = yield* extractWith(
                '[{"description":"coffee","amount":50,"currency":"EUR"},{"description":"taxi","amount":20,"currency":"EUR"}]',
                'coffee fifty euros taxi twenty euros'
            );

            expect(result).toEqual([
                { description: 'coffee', amount: 50, currency: CurrencyEnum.EUR },
                { description: 'taxi', amount: 20, currency: CurrencyEnum.EUR }
            ]);
        })
    );

    it.effect('does not spread one spoken currency over several items when the phrase has no separators', () =>
        Effect.gen(function* () {
            const result = yield* extractWith(
                '[{"description":"coffee","amount":50,"currency":null},{"description":"taxi","amount":20,"currency":null}]',
                'coffee fifty euros taxi twenty dollars'
            );

            expect(result).toEqual([
                { description: 'coffee', amount: 50, currency: null },
                { description: 'taxi', amount: 20, currency: null }
            ]);
        })
    );
});
