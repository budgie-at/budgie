import { LanguageEnum } from '@budgie/contracts';

interface ReplayQuestions {
    readonly spending: (name: string, period: string) => string;
    readonly largest: (period: string) => string;
    readonly periods: readonly [march: string, april: string, may: string, june: string, year: string];
    readonly compare: (first: string, second: string) => string;
    readonly months: readonly [january: string, february: string, march: string, april: string, may: string];
    readonly change: string;
    readonly notable: string;
    readonly savings: (first: string, second: string) => string;
    readonly half: (name: string) => string;
    readonly cut: (name: string, percentage: number) => string;
    readonly history: string;
    readonly unsupported: readonly string[];
    readonly handoff: readonly string[];
}

export const REPLAY_QUESTIONS = {
    [LanguageEnum.EN]: {
        spending: (name, period) => `How much did I spend at ${name} ${period}?`,
        largest: period => `What was my biggest purchase ${period}?`,
        periods: ['in March', 'in April', 'last month', 'this month', 'this year'],
        compare: (first, second) => `Why did I spend more in ${first} than in ${second}?`,
        months: ['January', 'February', 'March', 'April', 'May'],
        change: 'Why am I saving less this month?',
        notable: 'What stood out in my spending this month?',
        savings: (first, second) => `Why did I save less in ${first} than in ${second}?`,
        half: name => `What if I cut ${name} spending in half?`,
        cut: (name, percentage) => `What if I cut spending on ${name} by ${percentage}%?`,
        history: 'Show me the last six months.',
        unsupported: [
            'What if I cut Restaurants by a third?',
            'What if I cut Restaurants to 25%?',
            'What if I cut Restaurants by €50?',
            'What if I cut Restaurants and Transport by 20%?',
            'What if I cut Restaurants by 20% on weekends?',
            'What if I cut Restaurants by 20% in cash?',
            'What if I cut Restaurants by 20% next month?',
            'What if I cut Restaurants by 20% or 30%?',
            'What if I cut Restaurants by 12.5%?',
            'What if I cut Restaurants by -5%?',
            'What if I cut Restaurants by 20% again?',
            'What if I cut Restaurants by 20% without refunds?',
            'Why am I saving less this month on my credit card?',
            'Why did I save less in April than in April?'
        ],
        handoff: ['What are my account balances?', 'When is my next payday?']
    },
    [LanguageEnum.UK]: {
        spending: (name, period) => `Скільки я витратив у ${name} ${period}?`,
        largest: period => `Яка була моя найбільша покупка ${period}?`,
        periods: ['у березні', 'у квітні', 'минулого місяця', 'цього місяця', 'цього року'],
        compare: (first, second) => `Чому я витратив більше у ${first}, ніж у ${second}?`,
        months: ['січні', 'лютому', 'березні', 'квітні', 'травні'],
        change: 'Чому я менше заощаджую цього місяця?',
        notable: 'Що виділяється в моїх витратах цього місяця?',
        savings: (first, second) => `Чому я заощадив менше у ${first}, ніж у ${second}?`,
        half: name => `Що як я скорочу витрати на ${name} вдвічі?`,
        cut: (name, percentage) => `Що як я скорочу витрати на ${name} на ${percentage}%?`,
        history: 'Покажи останні шість місяців.',
        unsupported: [
            'Що як я скорочу витрати на Restaurants на третину?',
            'Що як я скорочу витрати на Restaurants до 25%?',
            'Що як я скорочу витрати на Restaurants на 50 євро?',
            'Що як я скорочу витрати на Restaurants і Transport на 20%?',
            'Що як я скорочу витрати на Restaurants на 20% у вихідні?',
            'Що як я скорочу витрати на Restaurants готівкою на 20%?',
            'Що як я скорочу витрати на Restaurants на 20% наступного місяця?',
            'Що як я скорочу витрати на Restaurants на 20% або 30%?',
            'Що як я скорочу витрати на Restaurants на 12,5%?',
            'Що як я скорочу витрати на Restaurants на -5%?',
            'Що як я знову скорочу витрати на Restaurants на 20%?',
            'Що як я скорочу витрати на Restaurants на 20% без повернень?',
            'Чому я менше заощаджую цього місяця на кредитній картці?',
            'Чому я заощадив менше у квітні, ніж у квітні?'
        ],
        handoff: ['Які залишки на моїх рахунках?', 'Коли наступна зарплата?']
    },
    [LanguageEnum.DE]: {
        spending: (name, period) => `Wie viel habe ich ${period} bei ${name} ausgegeben?`,
        largest: period => `Was war mein größter Einkauf ${period}?`,
        periods: ['im März', 'im April', 'letzten Monat', 'diesen Monat', 'dieses Jahr'],
        compare: (first, second) => `Warum habe ich im ${first} mehr ausgegeben als im ${second}?`,
        months: ['Januar', 'Februar', 'März', 'April', 'Mai'],
        change: 'Warum spare ich diesen Monat weniger?',
        notable: 'Was fällt bei meinen Ausgaben diesen Monat auf?',
        savings: (first, second) => `Warum habe ich im ${first} weniger gespart als im ${second}?`,
        half: name => `Was wäre, wenn ich meine Ausgaben für ${name} halbiere?`,
        cut: (name, percentage) => `Was wäre, wenn ich meine Ausgaben für ${name} um ${percentage}% reduziere?`,
        history: 'Zeig mir die letzten sechs Monate.',
        unsupported: [
            'Was wäre, wenn ich meine Ausgaben für Restaurants um ein Drittel reduziere?',
            'Was wäre, wenn ich meine Ausgaben für Restaurants auf 25% reduziere?',
            'Was wäre, wenn ich meine Ausgaben für Restaurants um 50 Euro reduziere?',
            'Was wäre, wenn ich meine Ausgaben für Restaurants und Transport um 20% reduziere?',
            'Was wäre, wenn ich meine Ausgaben für Restaurants am Wochenende um 20% reduziere?',
            'Was wäre, wenn ich meine Ausgaben für Restaurants in bar um 20% reduziere?',
            'Was wäre, wenn ich meine Ausgaben für Restaurants nächsten Monat um 20% reduziere?',
            'Was wäre, wenn ich meine Ausgaben für Restaurants um 20% oder 30% reduziere?',
            'Was wäre, wenn ich meine Ausgaben für Restaurants um 12,5% reduziere?',
            'Was wäre, wenn ich meine Ausgaben für Restaurants um -5% reduziere?',
            'Was wäre, wenn ich meine Ausgaben für Restaurants erneut um 20% reduziere?',
            'Was wäre, wenn ich meine Ausgaben für Restaurants ohne Erstattungen um 20% reduziere?',
            'Warum spare ich diesen Monat mit meiner Kreditkarte weniger?',
            'Warum habe ich im April weniger gespart als im April?'
        ],
        handoff: ['Wie hoch sind meine Kontostände?', 'Wann kommt mein nächstes Gehalt?']
    },
    [LanguageEnum.FR]: {
        spending: (name, period) => `Combien ai-je dépensé chez ${name} ${period} ?`,
        largest: period => `Quel a été mon plus gros achat ${period} ?`,
        periods: ['en mars', 'en avril', 'le mois dernier', 'ce mois-ci', 'cette année'],
        compare: (first, second) => `Pourquoi ai-je dépensé plus en ${first} qu’en ${second} ?`,
        months: ['janvier', 'février', 'mars', 'avril', 'mai'],
        change: 'Pourquoi est-ce que j’épargne moins ce mois-ci ?',
        notable: 'Qu’est-ce qui ressort de mes dépenses ce mois-ci ?',
        savings: (first, second) => `Pourquoi ai-je épargné moins en ${first} qu’en ${second} ?`,
        half: name => `Et si je réduisais de moitié mes dépenses pour ${name} ?`,
        cut: (name, percentage) => `Et si je réduisais mes dépenses pour ${name} de ${percentage} % ?`,
        history: 'Montre-moi les six derniers mois.',
        unsupported: [
            'Et si je réduisais mes dépenses pour Restaurants d’un tiers ?',
            'Et si je réduisais mes dépenses pour Restaurants à 25 % ?',
            'Et si je réduisais mes dépenses pour Restaurants de 50 euros ?',
            'Et si je réduisais mes dépenses pour Restaurants et Transport de 20 % ?',
            'Et si je réduisais mes dépenses pour Restaurants de 20 % le week-end ?',
            'Et si je réduisais mes dépenses pour Restaurants en espèces de 20 % ?',
            'Et si je réduisais mes dépenses pour Restaurants de 20 % le mois prochain ?',
            'Et si je réduisais mes dépenses pour Restaurants de 20 % ou 30 % ?',
            'Et si je réduisais mes dépenses pour Restaurants de 12,5 % ?',
            'Et si je réduisais mes dépenses pour Restaurants de -5 % ?',
            'Et si je réduisais encore mes dépenses pour Restaurants de 20 % ?',
            'Et si je réduisais mes dépenses pour Restaurants de 20 % hors remboursements ?',
            'Pourquoi est-ce que j’épargne moins ce mois-ci avec ma carte de crédit ?',
            'Pourquoi ai-je épargné moins en avril qu’en avril ?'
        ],
        handoff: ['Quels sont les soldes de mes comptes ?', 'Quand vais-je recevoir mon prochain salaire ?']
    },
    [LanguageEnum.ES]: {
        spending: (name, period) => `¿Cuánto gasté en ${name} ${period}?`,
        largest: period => `¿Cuál fue mi compra más grande ${period}?`,
        periods: ['en marzo', 'en abril', 'el mes pasado', 'este mes', 'este año'],
        compare: (first, second) => `¿Por qué gasté más en ${first} que en ${second}?`,
        months: ['enero', 'febrero', 'marzo', 'abril', 'mayo'],
        change: '¿Por qué ahorro menos este mes?',
        notable: '¿Qué destaca en mis gastos de este mes?',
        savings: (first, second) => `¿Por qué ahorré menos en ${first} que en ${second}?`,
        half: name => `¿Y si reduzco a la mitad mis gastos en ${name}?`,
        cut: (name, percentage) => `¿Y si reduzco mis gastos en ${name} un ${percentage}%?`,
        history: 'Muéstrame los últimos seis meses.',
        unsupported: [
            '¿Y si reduzco mis gastos en Restaurants un tercio?',
            '¿Y si reduzco mis gastos en Restaurants al 25%?',
            '¿Y si reduzco mis gastos en Restaurants en 50 euros?',
            '¿Y si reduzco mis gastos en Restaurants y Transport un 20%?',
            '¿Y si reduzco mis gastos en Restaurants un 20% los fines de semana?',
            '¿Y si reduzco mis gastos en Restaurants en efectivo un 20%?',
            '¿Y si reduzco mis gastos en Restaurants un 20% el mes que viene?',
            '¿Y si reduzco mis gastos en Restaurants un 20% o un 30%?',
            '¿Y si reduzco mis gastos en Restaurants un 12,5%?',
            '¿Y si reduzco mis gastos en Restaurants un -5%?',
            '¿Y si vuelvo a reducir mis gastos en Restaurants un 20%?',
            '¿Y si reduzco mis gastos en Restaurants un 20% sin reembolsos?',
            '¿Por qué ahorro menos este mes con mi tarjeta de crédito?',
            '¿Por qué ahorré menos en abril que en abril?'
        ],
        handoff: ['¿Cuál es el saldo de mis cuentas?', '¿Cuándo cobro mi próximo sueldo?']
    }
} satisfies Record<LanguageEnum, ReplayQuestions>;
