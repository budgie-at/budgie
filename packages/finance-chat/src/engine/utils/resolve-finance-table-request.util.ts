import { LanguageEnum } from '@budgie/contracts';

import { isDefined, isString } from '@rnw-community/shared';

import { FINANCE_LOOKUP_LOCALES } from '../constant/finance-lookup-locales.constant';
import { FINANCE_TABLE_CLARIFICATION } from '../constant/finance-table-clarification.constant';
import { FinanceChatEventEnum } from '../enum/finance-chat-event.enum';
import { FinanceChatToolEnum } from '../enum/finance-chat-tool.enum';
import { FinanceInsightKindEnum } from '../enum/finance-insight-kind.enum';

import { formatFinanceTable } from './format-finance-table.util';
import { normalizeFinanceQuestion } from './normalize-finance-question.util';
import { resolveFinanceCategoryLookup } from './resolve-finance-category-lookup.util';

import type { FinanceChatAskInterface } from '../interface/finance-chat-ask.interface';
import type { FinanceChatEvent } from '../interface/finance-chat-event.type';
import type { FinanceDirectLookupInterface } from '../interface/finance-direct-lookup.interface';

const PATTERNS = {
    [LanguageEnum.EN]: {
        cue: /(?:^(?:a )?tables?\b|\b(?:as|in|into|show|give|make|create|display|render|format|present|put|turn) (?:me )?(?:a |the )?tables?\b|\btabular\b)/iu,
        previous:
            /^(?:(?:can|could|would) you )?(?:please )?(?:(?:put|show|display|present|render|give|format|turn) (?:me )?(?:(?:it|that|this|those|these|the results?|the previous answer) )?)?(?:(?:in|into|as) )?(?:a )?table(?: please)?$/iu,
        followUpCommand:
            /^(?:(?:can|could|would) you )?(?:please )?(?:put|show|display|present|render|give|format|turn) (?:me )?(?:(?:it|that|this|those|these|the results?|the previous answer) )?(?:(?:in|into|as) )?(?:a )?table\b/iu,
        prefix: /^(?:(?:can|could|would) you )?(?:(?:show|make|give|create)(?: me)? )?(?:a )?table (?:of|for|showing|with) /iu,
        suffix: /(?:[?.!,]? (?:show|put|display) (?:it|that|this))? (?:as|in|into) (?:a )?table(?: please)?$/iu,
        monthly: /^(?:my )?(?:monthly (?:expenses|spending)|(?:spending|expenses) by month)$/iu,
        budget: /^(?:my |the )?(?:current )?budget(?: status| by category)?$/iu,
        bills: /^(?:my |the )?(?:upcoming )?bills(?: due(?: in the next (?:14 days|two weeks))?)?$/iu
    },
    [LanguageEnum.UK]: {
        cue: /(?:^| )таблиц(?:я|і|ю|ею|ях)(?: |$)/iu,
        previous:
            /^(?:(?:покажи|виведи|подай|оформи) (?:мені )?(?:це |їх |результати )?)?(?:(?:у|в) (?:вигляді )?таблиці|таблицею|таблиця)$/iu,
        followUpCommand: /^(?:покажи|виведи|подай|оформи) (?:мені )?(?:це |їх |результати )?(?:(?:у|в) (?:вигляді )?таблиці|таблицею)/iu,
        prefix: /^(?:покажи (?:мені )?)?таблиц[яю] (?:з |для )?/iu,
        suffix: /(?:[?.!,]? (?:покажи|подай)(?: це)?)? (?:(?:у|в) (?:вигляді )?таблиці|таблицею)$/iu,
        monthly: /^(?:мої |моїх )?витрати? за місяцями$/iu,
        budget: /^(?:мій |мого )?(?:поточний )?бюджет(?:у| за категоріями)?$/iu,
        bills: /^(?:мої |моїх )?(?:найближчі |майбутні )?рахунк(?:и|ів)(?: до сплати)?$/iu
    },
    [LanguageEnum.DE]: {
        cue: /(?:^| )tabellen?(?: |$)/iu,
        previous: /^(?:(?:zeig|zeige|stell|stelle) (?:mir )?(?:das|es|die ergebnisse) )?(?:(?:als|in) (?:einer? )?)?tabelle(?: dar)?$/iu,
        followUpCommand: /^(?:zeig|zeige|stell|stelle) (?:mir )?(?:das|es|die ergebnisse) (?:als|in) (?:einer? )?tabelle\b/iu,
        prefix: /^(?:zeige? (?:mir )?)?(?:eine )?tabelle (?:mit |für |über )/iu,
        suffix: /(?:[?.!,]? zeige? (?:mir )?(?:das|es))? (?:als |in einer )tabelle(?: an)?$/iu,
        monthly: /^(?:meine[nr]? )?(?:monatlichen? ausgaben|ausgaben nach monat(?:en)?)$/iu,
        budget: /^(?:mein(?:em)? |das )?(?:aktuelles )?budget(?: nach kategorien?)?$/iu,
        bills: /^(?:meine[nr]? )?(?:anstehenden? |fälligen? )?rechnungen$/iu
    },
    [LanguageEnum.FR]: {
        cue: /(?:^| )tableaux?(?: |$)/iu,
        previous:
            /^(?:(?:montre|montrez|mets|mettez|affiche|présente)(?:-moi)? (?:ça|cela|ces résultats|le résultat) )?(?:(?:dans un|en|sous forme de) )?tableau$/iu,
        followUpCommand:
            /^(?:montre|montrez|mets|mettez|affiche|présente)(?:-moi)? (?:ça|cela|ces résultats|le résultat) (?:dans un|en|sous forme de) tableau\b/iu,
        prefix: /^(?:montre(?:z)?(?:-moi)? )?(?:un )?tableau (?:de |des |pour |avec )/iu,
        suffix: /(?:[?.!,]? (?:montre|mets|affiche) (?:ça|cela))? (?:dans un|en|sous forme de) tableau$/iu,
        monthly: /^(?:mes |les )?dépenses (?:mensuelles|par mois)$/iu,
        budget: /^(?:mon |le )?budget(?: actuel| par catégorie)?$/iu,
        bills: /^(?:mes |les )?factures(?: à venir| à payer)?$/iu
    },
    [LanguageEnum.ES]: {
        cue: /(?:^| )tablas?(?: |$)/iu,
        previous:
            /^(?:(?:muestra|muéstrame|pon|presenta) (?:eso|esto|los resultados) |(?:muéstralo|ponlo) )?(?:(?:en|como) (?:una )?)?tabla$/iu,
        followUpCommand:
            /^(?:(?:muestra|muéstrame|pon|presenta) (?:eso|esto|los resultados) |(?:muéstralo|ponlo) )(?:en|como) (?:una )?tabla\b/iu,
        prefix: /^(?:(?:muéstrame|muestra|dame) )?(?:una )?tabla (?:de|con|para) /iu,
        suffix: /(?:[?.!,]? (?:muéstralo|ponlo))? (?:en|como) (?:una )?tabla$/iu,
        monthly: /^(?:mis |los )?gastos (?:mensuales|por mes)$/iu,
        budget: /^(?:mi |el )?presupuesto(?: actual| por categoría)?$/iu,
        bills: /^(?:mis |las )?(?:próximas )?facturas(?: próximas| pendientes| por pagar)?$/iu
    }
} satisfies Record<LanguageEnum, Record<string, RegExp>>;

const shortcut = (subject: string, locale: (typeof FINANCE_LOOKUP_LOCALES)[number]): FinanceDirectLookupInterface | null => {
    const { language } = locale;
    const patterns = PATTERNS[language];
    const topic = subject.replace(locale.patterns.show, '');

    if (patterns.budget.test(topic)) {
        return { tool: FinanceChatToolEnum.BUDGET_STATUS, language, parameters: {} };
    }

    if (patterns.bills.test(topic)) {
        return { tool: FinanceChatToolEnum.RECURRING_CHARGES, language, parameters: {} };
    }

    if (patterns.monthly.test(topic)) {
        return { tool: FinanceChatToolEnum.SPENDING_TREND, language, parameters: {} };
    }

    return resolveFinanceCategoryLookup(topic, locale, true);
};

const resolveLocaleTable = (
    question: string,
    locale: (typeof FINANCE_LOOKUP_LOCALES)[number],
    input: FinanceChatAskInterface,
    resolveDirect: (input: FinanceChatAskInterface) => FinanceDirectLookupInterface | string | null
): FinanceDirectLookupInterface | FinanceChatEvent | null => {
    const { language } = locale;
    const patterns = PATTERNS[language];

    if (!patterns.cue.test(question)) {
        return null;
    }

    if (patterns.previous.test(question)) {
        const snapshot = input.history.at(-1)?.tableSnapshot;
        const source = snapshot?.today === input.today && snapshot.baseCurrency === input.baseCurrency ? snapshot.source : null;

        return formatFinanceTable(source, language, input);
    }

    const subject = question.replace(patterns.prefix, '').replace(patterns.suffix, '').trim();
    const invalid = { type: FinanceChatEventEnum.ANSWER_DONE, text: FINANCE_TABLE_CLARIFICATION[language], sources: [] } as const;

    if (subject === question) {
        return patterns.followUpCommand.test(question) ? invalid : null;
    }

    if (patterns.cue.test(subject)) {
        return invalid;
    }

    const lookup = shortcut(subject, locale) ?? resolveDirect({ ...input, question: subject });

    if (
        !isDefined(lookup) ||
        isString(lookup) ||
        lookup.insight?.kind === FinanceInsightKindEnum.NOTABLE ||
        (lookup.tool === FinanceChatToolEnum.COMPARE_PERIODS && lookup.insight?.kind !== FinanceInsightKindEnum.CHANGE) ||
        lookup.tool === FinanceChatToolEnum.FIND_TRANSACTIONS
    ) {
        return invalid;
    }

    return lookup;
};

export const resolveFinanceTableRequest = (
    input: FinanceChatAskInterface,
    resolveDirect: (input: FinanceChatAskInterface) => FinanceDirectLookupInterface | string | null
): FinanceDirectLookupInterface | FinanceChatEvent | null => {
    const question = normalizeFinanceQuestion(input.question);

    for (const locale of FINANCE_LOOKUP_LOCALES) {
        const result = resolveLocaleTable(question, locale, input, resolveDirect);

        if (isDefined(result)) {
            return result;
        }
    }

    return null;
};
