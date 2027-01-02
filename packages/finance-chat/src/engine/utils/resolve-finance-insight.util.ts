import { LanguageEnum, SpendingKindEnum } from '@budgie/contracts';
import { endOfMonth } from 'date-fns/endOfMonth';
import { isValid } from 'date-fns/isValid';
import { parseISO } from 'date-fns/parseISO';
import { startOfMonth } from 'date-fns/startOfMonth';
import { subMonths } from 'date-fns/subMonths';

import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import { formatFinanceDay } from '../../tool/utils/format-finance-day.util';
import { FINANCE_INSIGHT_CLARIFICATION } from '../constant/finance-insight-clarification.constant';
import { FINANCE_LOOKUP_LOCALES } from '../constant/finance-lookup-locales.constant';
import { FinanceChatToolEnum } from '../enum/finance-chat-tool.enum';
import { FinanceInsightKindEnum } from '../enum/finance-insight-kind.enum';
import { FinancePeriodEnum } from '../enum/finance-period.enum';

import { normalizeFinanceQuestion } from './normalize-finance-question.util';
import { resolveFinanceMonths } from './resolve-finance-months.util';

import type { FinanceChatAskInterface } from '../interface/finance-chat-ask.interface';
import type { FinanceChatTurnInterface } from '../interface/finance-chat-turn.interface';
import type { FinanceDirectLookupInterface } from '../interface/finance-direct-lookup.interface';

const PATTERNS = {
    [LanguageEnum.EN]: {
        cue: /\b(?:why (?:am i|did i|have i|do i (?!need\b)|(?:is|are|was|were|did|have) my) .*(?:sav(?:e|ing)|savings?).*(?:less|more|down|up|lower|higher|drop(?:ped)?|fall|fell|fallen|declin(?:ed|ing)|decreas(?:ed|ing)|increas(?:ed|ing)|chang(?:ed|ing))|\bhow did (?:my )?savings? change\b|\bsavings? (?:is|are|was|were|have|has|did)? ?(?:down|lower|higher|drop(?:ped)?|fall|fell|fallen|declin(?:ed|ing)|decreas(?:ed|ing)|chang(?:ed|ing))|(?:compare|simulated|hypothetical) .*savings|(?:show|chart|plot|graph) .*savings .*months|unusual .*spending|(?:unusual|notable) (?:purchases?|expenses?)|stood out .*(?:spending|expenses))/iu,
        scenario:
            /(?:^(?:(?:and )?what if i |how much (?:would|could) i save if i |(?:and )?if i ).*(?:\b(?:cut|cutting|halve|halved|halving|reduce|reduced|reducing|decrease|decreased|decreasing)\b|\b(?:spend|spent) (?:half\b|\d+\s*% less\b|.*?\bless on\b))|^should i .*(?:\bhalv(?:e|ed|ing)\b|\b(?:cut|reduce|decrease)\b.*(?:\bhalf\b|%|by (?:a |an |\d|\p{Sc}|half|another)|to \d))|^(?:halve |(?:cut|reduce|decrease) .*(?:\bhalf\b|%|by |to )))/iu,
        exclude: /\b(?:goal|account|target|plan|budget)s?\b/iu,
        modifier:
            /\b(?:again|another|already|instead|also|then|still|just|only|next|last|yesterday|tomorrow|to|twice|over|before|after|this|that|those|if|income|salary|transactions?|savings|weekends?|weekdays?|weeks?|months?|years?)\b/iu,
        dependent:
            /^(?:and |what about |what if |show me |then )?(?:\d+\s*%|(?:that|it|another|again|half|instead|the simulation|the hypothetical|the same|last \d+ months|the last .+ months|anything unusual|what stood out)\b)/iu,
        change: /^(?:why (?:am i saving|did i save|have i saved|do i save) (?:less|more)|why (?:is|are|were|was) my savings? (?:down|up|lower|higher)|why (?:did my savings (?:drop|fall|change|decrease|increase)|have my savings (?:dropped|fallen|changed))|(?:compare|how did) my savings(?: change)?)$/iu,
        notable:
            /^(?:what (?:was|is) unusual (?:about|in) my spending|what stood out (?:in|about) my (?:spending|expenses)|(?:were there |did i have )?any (?:unusual|notable) (?:expenses|purchases)|(?:was there )?an? (?:unusual|notable) (?:expense|purchase))$/iu,
        history:
            /^(?:(?:show|chart|plot|graph)(?: me)? )?(?:my )?(?:actual )?(?:net )?savings(?: (?:history|trend))?(?: (?:for|over|in))? ~$/iu,
        bare: /^(?:(?:show|chart|plot)(?: me)? |and |what about )?~$/iu,
        six: /(?:the )?(?:last|past) (?:six|6) months/iu,
        date: /(?:(?:(?<!\p{L})in )?@ (?:than|vs\.?|versus|and|with|to|compared (?:to|with)) (?:(?<!\p{L})in )?@|(?<!\p{L})in @|(?:(?<!\p{L})in )?~(?: (?:than|vs\.?|versus|and|with|to|compared (?:to|with)) (?:(?<!\p{L})in )?~)?)/iu,
        cut: /^(?:(?:and )?what if i |how much (?:would|could) i save if i |and if i )(?:(?:cut|reduced?|decreased?) (?:my )?(?:spending on |expenses (?:for|on) )?(.+?)(?: spending| expenses)? (?:by #|in half|by half)|(?:spend|spent) (?:# less|half as much) on (.+)|halved? (?:my )?(?:spending on )?(.+?)(?: spending| expenses)?)$/iu
    },
    [LanguageEnum.UK]: {
        cue: /(?:^чому (?!.*(?:важливо|потрібно|треба|варто|не можу|слід)).*(?:(?:відклад|відкл|заощад|накопич|економ).*(?:менше|більше|зменш|впал|знизил|зросл)|(?:менше|більше|зменш|впал|знизил|зросл).*(?:відклад|відкл|заощад|накопич|економ))|заощаджен.*(?:змін|зниз|зменш|останні)|порівняй .*заощад|незвичн.*(?:витрат|покупк)|виділя.*витрат)/iu,
        scenario:
            /(?:^(?:(?:а )?що(?: буде| зміниться)?,? як(?:що)? |а якщо |скільки я заощаджу,? якщо ).*(?:скорот|скороч|зменш|уріж|витрач.*(?:вдвічі|удвічі|наполовину|%|менше на ))|^чи варто .*(?:скорот|скороч|зменш|уріж).*(?:вдвічі|удвічі|наполовину|%|третин|на \d|до \d)|^(?:скорот|зменш|уріж).*(?:вдвічі|удвічі|наполовину|%|третин|на \d|до \d))/iu,
        exclude: /(?:ціл[іья]|рахун|план )/iu,
        modifier:
            /(?:^| )(?:ще|знову|повторно|потім|лише|тільки|додатково|тоді|дохід|доходи|зарплату|це|якщо|місяц(?:ь|я|і|ів)|тиж(?:день|ня|ні|нів)|вихідн(?:і|их)|вчора|завтра|до|у|в)(?: |$)/iu,
        dependent: /^(?:а |і |покажи )?(?:якщо |ще |тоді |це|замість|що виділя|щось незвичне|останні .+ місяц|\d+\s*%)/iu,
        change: /^(?:чому (?:я )?(?:(?:відкладаю|відклав|відклала|заощаджую|заощади(?:в|ла)|економлю|накопичую) (?:менше|більше)|(?:менше|більше) (?:відкладаю|відклав|відклала|заощаджую|заощади(?:в|ла)|економлю|накопичую))|чому (?:мої )?заощадження (?:зменшилися|впали|знизилися|зросли)|чому (?:зменшилися|впали|знизилися|зросли) (?:мої )?заощадження|порівняй (?:мої )?заощадження)$/iu,
        notable:
            /^(?:що (?:було )?незвичн(?:ого|е) (?:у|в|серед) (?:моїх )?витрат(?:ах)?|що виділя(?:лося|ється) (?:у|в|серед) (?:моїх )?витрат(?:ах)?|(?:чи )?були (?:якісь )?незвичні (?:витрати|покупки))$/iu,
        history: /^(?:покажи (?:мені )?)?(?:мої )?(?:фактичні )?заощадження (?:за )?~$/iu,
        bare: /^(?:покажи (?:мені )?|а )?(?:за )?~$/iu,
        six: /останні (?:шість|6) місяців/iu,
        date: /(?:(?:(?<!\p{L})(?:у|в|за) )?@( (?:менше|більше))?,? (?:ніж|та|і|з|порівняно з) (?:(?<!\p{L})[ув] )?@|(?<!\p{L})(?:у|в|за) @|(?:(?<!\p{L})(?:у|в|за) )?~( (?:менше|більше))?(?:,? (?:ніж|та|і|з|порівняно з) (?:(?<!\p{L})[ув] )?~)?)/iu,
        cut: /^(?:(?:а )?що(?: буде| зміниться)?,? як(?:що)? |а якщо |скільки я заощаджу,? якщо )(?:я )?(?:(?:скорочу|скоротити|зменшу|зменшити|уріжу|урізати) (?:мої )?(?:(?:вдвічі|удвічі|наполовину|на #) (?:витрати )?(?:на |у |в )?(.+)|(?:витрати )?(?:на |у |в )?(.+?) (?:вдвічі|удвічі|наполовину|на #))|витрача(?:ти|тиму) (?:на # менше|вдвічі менше) на (.+))$/iu
    },
    [LanguageEnum.DE]: {
        cue: /(?:warum (?!.*(?:soll|wichtig|kann|muss|brauche)).*(?:spar.*(?:weniger|mehr|gesunken|niedriger|geringer|gestiegen)|(?:weniger|mehr|gesunken|niedriger|geringer|gestiegen).*spar)|ersparnisse.*(?:letzten|gesunken)|vergleiche .*ersparnisse|(?:ungewöhnlich|auffällig|fiel|fällt).*(?:ausgaben|käufe)|ausgaben.*(?:ungewöhnlich|auffällig|auf$|aufgefallen))/iu,
        scenario:
            /(?:^(?:was (?:wäre|passiert),? wenn ich |was,? wenn ich |und wenn ich |wie viel würde ich sparen,? wenn ich |wenn ich ).*(?:halbier|reduzier|kürz|senk|(?:%|halb so viel) .*ausgeb)|^soll(?:te)? ich .*(?:halbier|(?:reduzier|kürz|senk).*(?:hälfte|halb|%|drittel|um \d|auf \d))|^(?:halbier|(?:reduzier|kürz|senk).*(?:hälfte|halb|%|drittel|um \d|auf \d)))/iu,
        exclude: /(?:sparziel|sparkonto|sparplan)/iu,
        modifier:
            /(?:^| )(?:noch|zusätzlich|erneut|nochmals|nur|wieder|stattdessen|dann|einkommen|gehalt|wenn|am|an|in|auf|um|nächste[nrms]?|letzte[nrms]?|monat(?:en?)?|wochen?|wochenenden?|morgen|gestern)(?: |$)/iu,
        dependent: /^(?:und |zeige? (?:mir )?)?(?:wenn |noch |stattdessen|das |dann|die letzten .+ monate|was fiel auf|\d+\s*%)/iu,
        change: /^(?:warum spare ich (?:weniger|mehr)|warum habe ich (?:weniger|mehr) gespart|warum sind meine ersparnisse (?:gesunken|niedriger|geringer|gestiegen)|vergleiche meine ersparnisse)$/iu,
        notable:
            /^(?:was (?:war|ist) (?:an|bei) meinen ausgaben (?:ungewöhnlich|auffällig)|was (?:fällt|fiel) (?:bei|an) meinen ausgaben auf|was ist (?:bei|an) meinen ausgaben aufgefallen|gab es (?:ungewöhnliche|auffällige) (?:ausgaben|käufe))$/iu,
        history: /^(?:zeige? (?:mir )?)?(?:meine )?(?:tatsächlichen )?ersparnisse (?:für |über |in )?~$/iu,
        bare: /^(?:zeige? (?:mir )?|und )?~$/iu,
        six: /(?:die |der |den )?letzten (?:sechs|6) monaten?/iu,
        date: /(?:(?:(?<!\p{L})im )?@( (?:weniger|mehr)(?: gespart)?)? (?:als|und|mit|verglichen mit) (?:(?<!\p{L})im )?@|(?<!\p{L})im @|(?:(?<!\p{L})im )?~( (?:weniger|mehr)(?: gespart)?)?(?: (?:als|und|mit|verglichen mit) (?:(?<!\p{L})im )?~)?)/iu,
        cut: /^(?:was (?:wäre|passiert),? wenn ich |was,? wenn ich |und wenn ich |wie viel würde ich sparen,? wenn ich )(?:(?:meine |die )?(?:ausgaben für )?(.+?)(?:-?ausgaben)? (?:halbier(?:e|en würde|te)|(?:um #|um die hälfte) (?:reduzier|senk|kürz)(?:e|en würde|te))|(?:# weniger|halb so viel) für (.+) ausgebe)$/iu
    },
    [LanguageEnum.FR]: {
        cue: /(?:pourquoi (?:est-ce que |j'|ai-je |épargné-je |économisé-je |mon |mes )(?!.*(?:devrais|dois|important|peux pas|faut)).*(?:(?:épargn|économis|mis de côté).*(?:moins|plus|baiss|diminu|augment)|(?:moins|plus|baiss|diminu|augment).*(?:épargn|économis|mis de côté))|épargne.*(?:derniers|baiss)|compare .*épargne|(?:inhabituel|remarquable|ressort|marquant|démarque).*dépens|(?:dépens|achat).*inhabituel)/iu,
        scenario:
            /(?:^(?:(?:et )?si je |que se passerait-il si je |combien économiserais-je si je ).*(?:rédui|diminu|divis|dépens.*(?:%|de moins|deux fois moins|moitié))|^devrais-je .*(?:divis.*par deux|(?:rédui|diminu).*(?:moitié|%|tiers|de \d|à \d))|^(?:rédui|diminu|divis).*(?:moitié|par deux|%|tiers|de \d|à \d))/iu,
        exclude: /(?:objectif|compte|plan )/iu,
        modifier:
            /(?:^| )(?:encore|déjà|seulement|uniquement|aussi|ensuite|alors|revenus?|salaire|si|mois|semaines?|week-ends?|hier|demain|prochaines?)(?: |$)/iu,
        dependent: /^(?:et |montre(?:-moi)? )?(?:si |encore |plutôt|ça|cela|les .+ derniers mois|\d+\s*%)/iu,
        change: /^(?:pourquoi (?:est-ce que )?(?:j'épargne|j'économise|épargné-je|économisé-je|ai-je (?:épargné|économisé|mis de côté)|j'ai (?:épargné|économisé|mis de côté)) (?:moins|plus)|pourquoi (?:ai-je|(?:est-ce que )?j'ai) (?:moins|plus) (?:épargné|économisé)|pourquoi (?:mon épargne a|mes économies ont)(?:-t-elle|-elles)? (?:baissé|diminué|augmenté)|compare mon épargne)$/iu,
        notable:
            /^(?:qu'y a-t-il (?:eu )?d'inhabituel dans mes dépenses|qu'est-ce qui (?:était inhabituel|a été inhabituel|ressort|est ressorti|se démarque) (?:dans|de) mes dépenses|quelles dépenses (?:étaient|ont été|sont) inhabituelles|ai-je (?:eu|fait) des (?:dépenses|achats) inhabituel(?:le)?s)$/iu,
        history:
            /^(?:montre(?:-moi)? |affiche )?(?:mon épargne|mes économies)(?: réelles?)? (?:sur |des |pour |pendant |au cours des )?~$/iu,
        bare: /^(?:montre(?:-moi)? |affiche |et )?~$/iu,
        six: /(?:les )?(?:six|6) derniers mois/iu,
        date: /(?:(?:(?<!\p{L})(?:en|de) )?@ (?:qu'en |et |avec |par rapport (?:à |au mois de ))(?:(?<!\p{L})(?:en|de) )?@|(?<!\p{L})en @|(?:(?<!\p{L})(?:en|de) )?~(?: (?:qu'en |et |avec |par rapport (?:à |au mois de ))(?:(?<!\p{L})(?:en|de) )?~)?)/iu,
        cut: /^(?:et si je |que se passerait-il si je |combien économiserais-je si je )(?:(?:réduisais|réduis|diminuais|diminue|divisais) (?:mes |les )?(?:(?:de moitié|de #) (?:mes |les )?(?:dépenses (?:de |en |au |pour (?:les? |la )?))?(.+)|(?:dépenses (?:de |en |au |pour (?:les? |la )?))?(.+?) (?:de moitié|de #|par deux))|dépensais (?:# de moins|deux fois moins) (?:au |en |pour (?:les? |la )?)(.+))$/iu
    },
    [LanguageEnum.ES]: {
        cue: /(?:por qué (?!ahorrar\b)(?!.*(?:debería|debo|importante|no puedo|necesito)).*(?:ahorr.*(?:menos|más|baj|disminu|sub)|(?:menos|más|baj|disminu|sub).*ahorr)|ahorros?.*(?:últimos|baj)|compara .*ahorr|(?:inusual|destac|llamativ|fuera de lo común).*gast|(?:gast|compr).*inusual)/iu,
        scenario:
            /(?:^(?:(?:y )?si |qué (?:pasa|pasaría|ocurriría) si |cuánto ahorraría si ).*(?:recort|reduj|redu[zc]|disminuy|gast(?:o|ara) .*(?:%|la mitad|menos en ))|^debería .*(?:recort|redu[zc]|disminuy).*(?:mitad|%|tercio|en \d|un \d|al \d)|^(?:recort|redu[zc]|disminuy).*(?:mitad|%|tercio|en \d|un \d|al \d))/iu,
        exclude: /(?:meta|objetivo|cuenta|plan )/iu,
        modifier:
            /(?:^| )(?:otra|otro|adicional|ya|sólo|solo|también|luego|entonces|ingresos?|salario|si|mes(?:es)?|semanas?|ayer|mañana|próxim[oa]s?)(?: |$)/iu,
        dependent: /^(?:y |muéstrame )?(?:si |otro |eso|en su lugar|los .+ meses|\d+\s*%)/iu,
        change: /^(?:por qué (?:ahorro|ahorré|he ahorrado|estoy ahorrando) (?:menos|más)|por qué (?:mis ahorros (?:han bajado|bajaron|disminuyeron)|ha bajado mi ahorro|bajaron mis ahorros)|compara (?:mis ahorros|mi ahorro))$/iu,
        notable:
            /^(?:qué (?:fue|hubo de|hay de) inusual en mis gastos|qué (?:destacó|destaca|sobresalió) en mis gastos|(?:tuve|hubo) (?:algún gasto inusual|gastos inusuales|compras inusuales))$/iu,
        history: /^(?:muéstrame |muestra |enséñame )?(?:mis ahorros|mi ahorro)(?: real| reales)? (?:de |durante |en |para )?~$/iu,
        bare: /^(?:muéstrame |muestra |enséñame |y )?~$/iu,
        six: /(?:los )?últimos (?:seis|6) meses/iu,
        date: /(?:(?:(?<!\p{L})(?:en|de) )?@ (?:que|y|con|frente a|comparado con) (?:(?<!\p{L})(?:en|de) )?@|(?<!\p{L})en @|(?:(?<!\p{L})(?:en|de) )?~(?: (?:que|y|con|frente a|comparado con) (?:(?<!\p{L})(?:en|de) )?~)?)/iu,
        cut: /^(?:y si |qué (?:pasa|pasaría|ocurriría) si |cuánto ahorraría si )(?:(?:reduzco|redujera|redujese|recorto|recortara|disminuyo) (?:mis? |los |el )?(?:(?:a la mitad|en (?:un )?#) (?:mis? |los |el )?(?:gastos? (?:en |de ))?(.+)|(?:gastos? (?:en |de ))?(.+?) (?:a la mitad|en (?:un )?#|un #))|gast(?:o|ara) (?:# menos|la mitad) en (.+))$/iu
    }
} satisfies Record<LanguageEnum, Record<string, RegExp>>;

const monthRange = (day: Date) => ({ from: formatFinanceDay(startOfMonth(day)), to: formatFinanceDay(endOfMonth(day)) });

const actualMonth = (from: string, today: string) => {
    const start = parseISO(from);
    if (!isValid(start) || formatFinanceDay(start) !== from || start.getDate() !== 1 || from > today) {
        return null;
    }
    const end = formatFinanceDay(endOfMonth(start));

    return { from, to: end > today ? today : end };
};

const eligible = (turn: FinanceChatTurnInterface | undefined, today: string) => {
    const scope = turn?.insightScope;
    if (!isDefined(scope) || scope.today !== today) {
        return false;
    }

    return scope.kind === FinanceInsightKindEnum.HISTORY
        ? scope.from === monthRange(subMonths(parseISO(today), 5)).from && scope.to === today
        : actualMonth(scope.from, today)?.to === scope.to;
};

const implicitMonth = (turn: FinanceChatTurnInterface | undefined, today: string) => {
    const insight = turn?.insightScope;
    if (isDefined(insight) && insight.kind !== FinanceInsightKindEnum.HISTORY) {
        return eligible(turn, today) ? { from: insight.from, to: insight.to } : null;
    }
    const spending = turn?.spendingScope;

    return actualMonth(spending?.kind === SpendingKindEnum.EXPENSE ? spending.monthStart : monthRange(parseISO(today)).from, today);
};

const stripDateMatch = (question: string, marked: string, named: readonly RegExpExecArray[], date: RegExpExecArray | null) => {
    if (!isDefined(date)) {
        return { rest: question, usedNamed: named.slice(0, 0) };
    }
    const start = marked.slice(0, date.index).split('@').length - 1;
    const size = date[0].split('@').length - 1;
    const stripped = marked
        .replace(date[0], date.slice(1).find(isNotEmptyString) ?? '')
        .trim()
        .replaceAll(/ +/gu, ' ');
    const unused = [...named.slice(0, start), ...named.slice(start + size)];

    return { rest: unused.reduce((text, item) => text.replace('@', item[0]), stripped), usedNamed: named.slice(start, start + size) };
};

const resolveRelativeRanges = (relative: readonly (FinancePeriodEnum | undefined)[], today: string) => {
    const offset = Number(relative[0] === FinancePeriodEnum.LAST_MONTH);
    const priorOffset = relative.length === 2 ? Number(relative[1] === FinancePeriodEnum.LAST_MONTH) : offset + 1;
    const now = parseISO(today);

    return { period: monthRange(subMonths(now, offset)), previousPeriod: monthRange(subMonths(now, priorOffset)) };
};

const parseMonths = (question: string, locale: (typeof FINANCE_LOOKUP_LOCALES)[number], today: string) => {
    const { periods, range, aliases, monthPattern, language } = locale;
    const named = [...question.matchAll(monthPattern)];
    const relative = [...question.matchAll(range)].map(match => periods.get(match[0].trim().toLowerCase()));
    const marked = question.replaceAll(monthPattern, '@').replaceAll(range, ' ~').trim();
    const { rest, usedNamed } = stripDateMatch(question, marked, named, PATTERNS[language].date.exec(marked));
    const count = usedNamed.length + relative.length;
    if (
        count > 2 ||
        rest.includes('~') ||
        (isNotEmptyArray(usedNamed) && isNotEmptyArray(relative)) ||
        relative.includes(FinancePeriodEnum.THIS_YEAR)
    ) {
        return null;
    }
    const ranges = isNotEmptyArray(usedNamed) ? resolveFinanceMonths(usedNamed, aliases, today) : resolveRelativeRanges(relative, today);

    return isDefined(ranges) && ranges.period.from !== ranges.previousPeriod.from ? { count, rest, ranges } : null;
};

const parseCut = (rest: string, locale: (typeof FINANCE_LOOKUP_LOCALES)[number]) => {
    const percentage = /([1-9]\d{0,2})\s*%/gu;
    const [amount, extra] = rest.matchAll(percentage);
    const percent = isDefined(amount) ? Number(amount[1]) : 50;
    const filter = PATTERNS[locale.language].cut.exec(rest.replaceAll(percentage, '#'))?.slice(1).find(isNotEmptyString);
    if (
        !isNotEmptyString(filter) ||
        isDefined(extra) ||
        percent > 100 ||
        locale.patterns.compound.test(filter) ||
        PATTERNS[locale.language].modifier.test(filter) ||
        !/^[\p{L}][\p{L}\p{M}'-]*(?: (?:& )?[\p{L}][\p{L}\p{M}'-]*){0,3}$/u.test(filter)
    ) {
        return null;
    }

    return { filter, percent };
};

const resolveScenario = (
    question: string,
    locale: (typeof FINANCE_LOOKUP_LOCALES)[number],
    today: string,
    previous: FinanceChatTurnInterface | undefined
): FinanceDirectLookupInterface | null => {
    const months = parseMonths(question, locale, today);
    if (!isDefined(months)) {
        return null;
    }
    const { change, notable } = PATTERNS[locale.language];
    if (change.test(months.rest) || notable.test(months.rest)) {
        const kind = change.test(months.rest) ? FinanceInsightKindEnum.CHANGE : FinanceInsightKindEnum.NOTABLE;

        return {
            tool: FinanceChatToolEnum.COMPARE_PERIODS,
            language: locale.language,
            insight: { kind, today },
            parameters: months.ranges
        };
    }
    const cut = parseCut(months.rest, locale);
    const period = months.count === 0 ? implicitMonth(previous, today) : actualMonth(months.ranges.period.from, today);

    return months.count <= 1 && isDefined(cut) && isDefined(period)
        ? {
              tool: FinanceChatToolEnum.SPENDING_SUMMARY,
              language: locale.language,
              insight: { kind: FinanceInsightKindEnum.CUT, today, percent: cut.percent },
              parameters: { period, filter: cut.filter }
          }
        : null;
};

const historyLookup = (language: LanguageEnum, today: string, previous?: FinanceChatTurnInterface): FinanceDirectLookupInterface => {
    const afterCut = previous?.insightScope?.kind === FinanceInsightKindEnum.CUT && eligible(previous, today);

    return {
        tool: FinanceChatToolEnum.SPENDING_TREND,
        language,
        insight: { kind: FinanceInsightKindEnum.HISTORY, today, ...(afterCut && { afterCut }) },
        parameters: {}
    };
};

const resolveLocaleInsight = (
    normalized: string,
    locale: (typeof FINANCE_LOOKUP_LOCALES)[number],
    today: string,
    previous: FinanceChatTurnInterface | undefined
): FinanceDirectLookupInterface | string | null => {
    const patterns = PATTERNS[locale.language];
    const trend = normalized.replace(patterns.six, '~');
    const explicit = patterns.history.test(trend);
    const bare = patterns.bare.test(trend);
    const matched =
        explicit ||
        (isDefined(previous?.insightScope) && (bare || patterns.dependent.test(normalized))) ||
        patterns.cue.test(normalized) ||
        patterns.scenario.test(normalized);
    if (!matched) {
        return null;
    }
    const clarify = patterns.exclude.test(normalized) ? null : FINANCE_INSIGHT_CLARIFICATION[locale.language];
    const day = parseISO(today);
    if (!isValid(day) || formatFinanceDay(day) !== today || /[@#~]/u.test(normalized)) {
        return clarify;
    }

    return explicit || (bare && eligible(previous, today))
        ? historyLookup(locale.language, today, previous)
        : (resolveScenario(normalized, locale, today, previous) ?? clarify);
};

export const resolveFinanceInsight = ({
    question,
    history,
    today
}: Pick<FinanceChatAskInterface, 'question' | 'history' | 'today' | 'language'>): FinanceDirectLookupInterface | string | null => {
    const normalized = normalizeFinanceQuestion(question).replaceAll('’', "'");
    const previous = history.at(-1);
    for (const locale of FINANCE_LOOKUP_LOCALES) {
        const result = resolveLocaleInsight(normalized, locale, today, previous);
        if (isDefined(result)) {
            return result;
        }
    }

    return null;
};
