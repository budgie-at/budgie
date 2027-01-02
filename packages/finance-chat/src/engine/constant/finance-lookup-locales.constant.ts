import { LanguageEnum } from '@budgie/contracts';

import { FinancePeriodEnum } from '../enum/finance-period.enum';

const PATTERNS = {
    [LanguageEnum.EN]: {
        show: /^(?:(?:can|could|would) you )?(?:show|display|list|give)(?: me)? /iu,
        categories: /^(?:my )?(?:spending|expenses)( by categor(?:y|ies))?$/iu,
        named: / in @(?= |$)/iu,
        current: 'this month',
        last: 'last month|the previous month',
        year: 'this year',
        spending: /^(?:how much|what) (?:did i spend|have i spent)(?: (on|at) (.+))?$/iu,
        merchant: /^at$/iu,
        qualifier: /^on (?:everything|all)$/iu,
        largest: /^(?:(?:what|which) (?:is|was) )?(?:my )?(?:biggest|largest|most expensive) (?:single )?(?:purchase|expense)$/iu,
        previous: /^(?:and |what about )?(?:the )?(?:month before|previous month)$/iu,
        compare:
            /^(?:(?:why )?(?:did i spend|have i spent) (?:more|less) in @ than (?:in )?@|compare (?:my )?spending (?:in )?@ (?:with|to|and|vs) (?:in )?@)$/iu,
        months: 'january february march april may june july august september october november december',
        compound:
            /^(?:it|this|that|these|those|them|him|her|me|us|myself|ourselves|there|here)$|(?:^| )(?:and|or|except|excluding|versus|vs|compared|than|by|not|with|without|including|plus|minus|average|per|each|every|daily|weekly|monthly|yearly|a|an|the|my|our|in|so far|using|on|at|for|most)(?: |$)/iu,
        clarify: 'Which two months should I compare? Include the year for each.'
    },
    [LanguageEnum.UK]: {
        show: /^(?:покажи|виведи|подай) (?:мені )?/iu,
        categories: /^(?:мої |моїх )?витрати?( за категоріями| по категоріях)?$/iu,
        named: / (?:[ув]|за) @(?= |$)/iu,
        current: 'цього місяця|за цей місяць',
        last: 'минулого місяця|за минулий місяць',
        year: 'цього року|за цей рік',
        spending: /^скільки (?:я )?(?:витратив|витратила|витрачено)(?: (на|у|в) (.+))?$/iu,
        merchant: /^(?:у|в)$/iu,
        qualifier: /^(?:[ву] (?:цілому|готівці)|на (?:все|усе))$/iu,
        largest: /^(?:яка (?:була )?)?(?:моя )?(?:найбільша|найдорожча) (?:покупка|витрата)$/iu,
        previous: /^(?:а |і )?(?:місяцем раніше|місяць до того|за попередній місяць|попереднього місяця)$/iu,
        compare:
            /^(?:чому (?:я )?витрати(?:в|ла) (?:у |в )?@ більше,? ніж (?:у |в )?@|чому (?:я )?витрати(?:в|ла) більше (?:у |в )?@,? ніж (?:у |в )?@|порівняй (?:мої )?витрати (?:за |у |в )?@ (?:і|та|з) (?:за |у |в )?@)$/iu,
        months: 'січень|січні|січня лютий|лютому|лютого березень|березні|березня квітень|квітні|квітня травень|травні|травня червень|червні|червня липень|липні|липня серпень|серпні|серпня вересень|вересні|вересня жовтень|жовтні|жовтня листопад|листопаді|листопада грудень|грудні|грудня',
        compound:
            /^(?:це|цей|цю|ці|цьому|цього|них|нього|неї|ній|мене|нас|себе|там|тут)$|(?:^| )(?:і|й|та|або|крім|без|ніж|порівняно|не|з|із|зі|включно|включаючи|плюс|мінус|середньому|щодня|щотижня|щомісяця|кожного|кожен|кожну|карткою|готівкою|за|на|станом|мо[їює]|мій|сво[їює]|свій|загалом|усього|всього)(?: |$)/iu,
        clarify: 'Які два місяці порівняти? Вкажіть рік для кожного.'
    },
    [LanguageEnum.DE]: {
        show: /^(?:zeige?|liste) (?:mir )?/iu,
        categories: /^(?:meine[nr]? )?ausgaben( nach kategorien?| je kategorie)?$/iu,
        named: / im @(?= |$)/iu,
        current: 'diesen monat|in diesem monat',
        last: 'letzten monat|im letzten monat',
        year: 'dieses jahr|in diesem jahr',
        spending: /^wie viel habe ich(?: (für|bei) (.+))? ausgegeben$/iu,
        merchant: /^bei$/iu,
        qualifier: /^für alles$/iu,
        largest: /^(?:was (?:ist|war) )?(?:mein )?(?:größter|teuerster) (?:einkauf|kauf)$/iu,
        previous: /^(?:und )?(?:im |der |den )?(?:monat davor|vormonat|vorigen monat)$/iu,
        compare:
            /^(?:warum habe ich im @ (?:mehr|weniger) (?:ausgegeben als im @|als im @ ausgegeben)|vergleiche (?:meine )?ausgaben im @ (?:mit|und) (?:im )?@)$/iu,
        months: 'januar februar märz april mai juni juli august september oktober november dezember',
        compound:
            /^(?:es|dies(?:e[nrms]?)?|sie|ihn|ihm|ihnen|mich|uns|dort|hier)$|(?:^| )(?:und|oder|außer|ohne|als|statt|nicht|mit|inklusive|einschließlich|plus|minus|durchschnitt|durchschnittlich|pro|je|jede[nsm]?|im|täglich|wöchentlich|monatlich|bisher|für|bei|de[rnms]|die|das|mein(?:e[nrms]?)?|insgesamt|bar)(?: |$)/iu,
        clarify: 'Welche zwei Monate soll ich vergleichen? Bitte gib jeweils das Jahr an.'
    },
    [LanguageEnum.FR]: {
        show: /^(?:montre(?:z)?(?:-moi)?|affiche(?:z)?) /iu,
        categories: /^(?:mes |les )?dépenses( par catégorie)?$/iu,
        named: / en @(?= |$)/iu,
        current: 'ce mois-ci|ce mois',
        last: 'le mois dernier|le mois passé',
        year: 'cette année',
        spending: /^combien (?:ai-je|j['’]ai) dépensé(?: (en|pour|chez|à) (.+))?$/iu,
        merchant: /^(?:chez|à)$/iu,
        qualifier: /^(?:en (?:tout|total|espèces|liquide|ligne)|pour tout)$/iu,
        largest: /^(?:quel (?:a été|est|était) )?(?:mon )?(?:plus gros achat|achat le plus (?:cher|élevé|important))$/iu,
        previous: /^(?:et )?(?:le )?mois (?:précédent|d['’]avant)$/iu,
        compare:
            /^(?:pourquoi (?:ai-je|j['’]ai) dépensé (?:plus|moins) en @ qu['’]en @|compare (?:mes |les )?dépenses (?:en |de )?@ (?:et|avec) (?:en |de |d['’])?@)$/iu,
        months: 'janvier février mars avril mai juin juillet août septembre octobre novembre décembre',
        compound:
            /^(?:ça|cela|ceci|eux|elles?|lui|moi|nous|ici|là)$|^l['’]|(?:^| )(?:et|ou|hors|sans|sauf|contre|pas|avec|y compris|dont|plus|moins|moyenne|par|chaque|quotidiennement|mensuellement|pour|chez|à|le|la|les|des|du|mon|ma|mes|en|au)(?: |$)/iu,
        clarify: 'Quels mois souhaitez-vous comparer ? Précisez l’année pour chacun.'
    },
    [LanguageEnum.ES]: {
        show: /^(?:muéstrame|muestra|dame) /iu,
        categories: /^(?:mis |los )?gastos( por categorías?)?$/iu,
        named: / en @(?= |$)/iu,
        current: 'este mes',
        last: 'el mes pasado|el mes anterior',
        year: 'este año',
        spending: /^cuánto (?:gasté|he gastado)(?: (en la tienda|en|para) (.+))?$/iu,
        merchant: /^en la tienda$/iu,
        qualifier: /^(?:en (?:total|efectivo|todo|línea)|para todo)$/iu,
        largest: /^(?:cuál (?:fue|es|ha sido) )?(?:mi )?(?:mayor compra|compra más (?:grande|cara))$/iu,
        previous: /^(?:y )?(?:el )?mes (?:anterior|de antes)$/iu,
        compare:
            /^(?:por qué (?:gasté|he gastado) (?:más|menos) en @ que en @|compara (?:mis |los )?gastos (?:en |de )?@ (?:y|con) (?:en |de )?@)$/iu,
        months: 'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre',
        compound:
            /^(?:est?[aeo]s?|ell[ao]s?|él|mí|nosotr[oa]s|ahí|allí|aquí)$|(?:^| )(?:y|o|sin|excepto|que|frente|no|con|incluyendo|incluido|más|menos|promedio|media|por|cada|al|diariamente|mensualmente|para|hasta|el|los|las?|mis?|en)(?: |$)/iu,
        clarify: '¿Qué dos meses quieres comparar? Indica el año de cada uno.'
    }
} satisfies Record<LanguageEnum, Record<string, string | RegExp>>;

export const FINANCE_LOOKUP_LOCALES = Object.values(LanguageEnum).map(language => {
    const patterns = PATTERNS[language];
    const aliases = patterns.months.split(' ');
    const names = aliases.join('|');
    const periods = new Map([
        ...patterns.current.split('|').map(value => [value, FinancePeriodEnum.THIS_MONTH] as const),
        ...patterns.last.split('|').map(value => [value, FinancePeriodEnum.LAST_MONTH] as const),
        ...patterns.year.split('|').map(value => [value, FinancePeriodEnum.THIS_YEAR] as const)
    ]);

    return {
        language,
        patterns,
        aliases,
        periods,
        range: new RegExp(`(?:^| )(?:${[...periods.keys()].join('|')})(?= |$)`, 'giu'),
        monthPattern: new RegExp(String.raw`(?<!\p{L})(${names})(?: (\d{4}))?(?![\p{L}\d])`, 'giu'),
        otherDate: new RegExp(String.raw`(?<!\p{L})(?:\d{4}|${names})(?!\p{L})`, 'iu')
    };
});
