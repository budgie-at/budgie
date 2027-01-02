import { LanguageEnum, SpendingKindEnum } from '@budgie/contracts';

import { isDefined, isString } from '@rnw-community/shared';

import { FinanceGroupByEnum } from '../../tool/enum/finance-group-by.enum';
import { FINANCE_LOOKUP_LOCALES } from '../constant/finance-lookup-locales.constant';
import { FINANCE_TABLE_CLARIFICATION } from '../constant/finance-table-clarification.constant';
import { FinanceChatEventEnum } from '../enum/finance-chat-event.enum';
import { FinanceChatToolEnum } from '../enum/finance-chat-tool.enum';
import { FinanceInsightKindEnum } from '../enum/finance-insight-kind.enum';
import { FinancePeriodEnum } from '../enum/finance-period.enum';

import { formatFinanceTable } from './format-finance-table.util';

import type { FinanceChatAskInterface } from '../interface/finance-chat-ask.interface';
import type { FinanceChatEvent } from '../interface/finance-chat-event.type';
import type { FinanceDirectLookupInterface } from '../interface/finance-direct-lookup.interface';

const PATTERNS = {
    [LanguageEnum.EN]: {
        cue: /(?:^(?:a )?tables?\b|\b(?:as|in|into|show|give|make|create|display|render|format|present|put|turn) (?:me )?(?:a |the )?tables?\b|\btabular\b)/iu,
        previous: /^(?:(?:can|could|would) you )?(?:please )?(?:(?:put|show|display|present|render|give|format|turn) (?:me )?(?:(?:it|that|this|those|these|the results?|the previous answer) )?)?(?:(?:in|into|as) )?(?:a )?table(?: please)?$/iu,
        prefix: /^(?:(?:can|could|would) you )?(?:(?:show|make|give|create)(?: me)? )?(?:a )?table (?:of|for|showing|with) /iu,
        suffix: /(?:[?.!,]? (?:show|put|display) (?:it|that|this))? (?:as|in|into) (?:a )?table(?: please)?$/iu,
        show: /^(?:(?:can|could|would) you )?(?:show|display|list|give)(?: me)? /iu,
        categories: /^(?:my )?(?:spending|expenses)(?: by categor(?:y|ies))?$/iu,
        monthly: /^(?:my )?(?:monthly (?:expenses|spending)|(?:spending|expenses) by month)$/iu,
        budget: /^(?:my |the )?(?:current )?budget(?: status| by category)?$/iu,
        bills: /^(?:my |the )?(?:upcoming )?bills(?: due(?: in the next (?:14 days|two weeks))?)?$/iu
    },
    [LanguageEnum.UK]: {
        cue: /(?:^| )таблиц(?:я|і|ю|ею|ях)(?: |$)/iu,
        previous: /^(?:(?:покажи|виведи|подай|оформи) (?:мені )?(?:це |їх |результати )?)?(?:(?:у|в) (?:вигляді )?таблиці|таблицею|таблиця)$/iu,
        prefix: /^(?:покажи (?:мені )?)?таблиц[яю] (?:з |для )?/iu,
        suffix: /(?:[?.!,]? (?:покажи|подай)(?: це)?)? (?:(?:у|в) (?:вигляді )?таблиці|таблицею)$/iu,
        show: /^(?:покажи|виведи|подай) (?:мені )?/iu,
        categories: /^(?:мої |моїх )?витрати?(?: за категоріями| по категоріях)?$/iu,
        monthly: /^(?:мої |моїх )?витрати? за місяцями$/iu,
        budget: /^(?:мій |мого )?(?:поточний )?бюджет(?:у| за категоріями)?$/iu,
        bills: /^(?:мої |моїх )?(?:найближчі |майбутні )?рахунк(?:и|ів)(?: до сплати)?$/iu
    },
    [LanguageEnum.DE]: {
        cue: /(?:^| )tabellen?(?: |$)/iu,
        previous: /^(?:(?:zeig|zeige|stell|stelle) (?:mir )?(?:das|es|die ergebnisse) )?(?:(?:als|in) (?:einer? )?)?tabelle(?: dar)?$/iu,
        prefix: /^(?:zeige? (?:mir )?)?(?:eine )?tabelle (?:mit |für |über )/iu,
        suffix: /(?:[?.!,]? zeige? (?:mir )?(?:das|es))? (?:als |in einer )tabelle(?: an)?$/iu,
        show: /^(?:zeige?|liste) (?:mir )?/iu,
        categories: /^(?:meine[nr]? )?ausgaben(?: nach kategorien?| je kategorie)?$/iu,
        monthly: /^(?:meine[nr]? )?(?:monatlichen? ausgaben|ausgaben nach monat(?:en)?)$/iu,
        budget: /^(?:mein(?:em)? |das )?(?:aktuelles )?budget(?: nach kategorien?)?$/iu,
        bills: /^(?:meine[nr]? )?(?:anstehenden? |fälligen? )?rechnungen$/iu
    },
    [LanguageEnum.FR]: {
        cue: /(?:^| )tableaux?(?: |$)/iu,
        previous: /^(?:(?:montre|montrez|mets|mettez|affiche|présente)(?:-moi)? (?:ça|cela|ces résultats|le résultat) )?(?:(?:dans un|en|sous forme de) )?tableau$/iu,
        prefix: /^(?:montre(?:z)?(?:-moi)? )?(?:un )?tableau (?:de |des |pour |avec )/iu,
        suffix: /(?:[?.!,]? (?:montre|mets|affiche) (?:ça|cela))? (?:dans un|en|sous forme de) tableau$/iu,
        show: /^(?:montre(?:z)?(?:-moi)?|affiche(?:z)?) /iu,
        categories: /^(?:mes |les )?dépenses(?: par catégorie)?$/iu,
        monthly: /^(?:mes |les )?dépenses (?:mensuelles|par mois)$/iu,
        budget: /^(?:mon |le )?budget(?: actuel| par catégorie)?$/iu,
        bills: /^(?:mes |les )?factures(?: à venir| à payer)?$/iu
    },
    [LanguageEnum.ES]: {
        cue: /(?:^| )tablas?(?: |$)/iu,
        previous: /^(?:(?:muestra|muéstrame|pon|presenta) (?:eso|esto|los resultados) |(?:muéstralo|ponlo) )?(?:(?:en|como) (?:una )?)?tabla$/iu,
        prefix: /^(?:(?:muéstrame|muestra|dame) )?(?:una )?tabla (?:de|con|para) /iu,
        suffix: /(?:[?.!,]? (?:muéstralo|ponlo))? (?:en|como) (?:una )?tabla$/iu,
        show: /^(?:muéstrame|muestra|dame) /iu,
        categories: /^(?:mis |los )?gastos(?: por categorías?)?$/iu,
        monthly: /^(?:mis |los )?gastos (?:mensuales|por mes)$/iu,
        budget: /^(?:mi |el )?presupuesto(?: actual| por categoría)?$/iu,
        bills: /^(?:mis |las )?(?:próximas )?facturas(?: próximas| pendientes| por pagar)?$/iu
    }
} satisfies Record<LanguageEnum, Record<string, RegExp>>;

const shortcut = (subject: string, locale: (typeof FINANCE_LOOKUP_LOCALES)[number]): FinanceDirectLookupInterface | null => {
    const { language, range, periods } = locale;
    const patterns = PATTERNS[language];
    const topic = subject.replace(patterns.show, '');

    if (patterns.budget.test(topic)) {
        return { tool: FinanceChatToolEnum.BUDGET_STATUS, language, parameters: {} };
    }

    if (patterns.bills.test(topic)) {
        return { tool: FinanceChatToolEnum.RECURRING_CHARGES, language, parameters: {} };
    }

    if (patterns.monthly.test(topic)) {
        return { tool: FinanceChatToolEnum.SPENDING_TREND, language, parameters: {} };
    }

    const [match, extra] = topic.matchAll(range);
    const period = isDefined(match) ? periods.get(match[0].trim().toLowerCase()) : FinancePeriodEnum.THIS_MONTH;

    return !isDefined(extra) && isDefined(period) && patterns.categories.test(topic.replace(range, '').trim())
        ? { tool: FinanceChatToolEnum.SPENDING_SUMMARY, language, parameters: { period, groupBy: FinanceGroupByEnum.CATEGORY, kind: SpendingKindEnum.EXPENSE } }
        : null;
};

export const resolveFinanceTableRequest = (
    input: FinanceChatAskInterface,
    resolveDirect: (input: FinanceChatAskInterface) => FinanceDirectLookupInterface | string | null
): FinanceDirectLookupInterface | FinanceChatEvent | null => {
    const question = input.question.trim().replace(/^¿/u, '').replace(/[?.!]+$/u, '').trimEnd().replaceAll(/\s+/gu, ' ');

    for (const locale of FINANCE_LOOKUP_LOCALES) {
        const { language } = locale;
        const patterns = PATTERNS[language];

        if (!patterns.cue.test(question)) {
            continue;
        }

        if (patterns.previous.test(question)) {
            const snapshot = input.history.at(-1)?.tableSnapshot;
            const source = snapshot?.today === input.today && snapshot.baseCurrency === input.baseCurrency ? snapshot.source : undefined;

            return formatFinanceTable(source, language, input, true);
        }

        const subject = question.replace(patterns.prefix, '').replace(patterns.suffix, '').trim();
        const invalid = { type: FinanceChatEventEnum.ANSWER_DONE, text: FINANCE_TABLE_CLARIFICATION[language], sources: [] } as const;

        if (subject === question || patterns.cue.test(subject)) {
            return invalid;
        }

        const lookup = shortcut(subject, locale) ?? resolveDirect({ ...input, question: subject });

        if (!isDefined(lookup) || isString(lookup) || (isDefined(lookup.insight) && lookup.insight.kind !== FinanceInsightKindEnum.HISTORY) ||
            lookup.tool === FinanceChatToolEnum.COMPARE_PERIODS || lookup.tool === FinanceChatToolEnum.FIND_TRANSACTIONS) {
            return invalid;
        }

        return lookup;
    }

    return null;
};
