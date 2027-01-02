import { LanguageEnum } from '@budgie/contracts';

import { REPLAY_QUESTIONS } from './finance-replay-questions';

export const REPLAY_LABELS = {
    [LanguageEnum.EN]: ['Groceries', 'Travel', 'Subscriptions', 'month to date'],
    [LanguageEnum.UK]: ['Продукти', 'Подорожі', 'Підписки', 'від початку місяця'],
    [LanguageEnum.DE]: ['Lebensmittel', 'Reisen', 'Abonnements', 'bisher im Monat'],
    [LanguageEnum.FR]: ['Épicerie', 'Voyages', 'Abonnements', 'mois en cours'],
    [LanguageEnum.ES]: ['Supermercado', 'Viajes', 'Suscripciones', 'mes hasta la fecha']
} as const satisfies Record<LanguageEnum, readonly string[]>;

const receipts = [
    ['Silpo', 360, 360, 400, 220],
    ['Trattoria Roma', 60, 90, 130, 80],
    ['Sushi Bar', 60, 90, 130, 110],
    ['Starbucks', 10, 10, 10, 5],
    ['Metro', 40, 40, 40, 30],
    ['Uber', 60, 60, 60, 45],
    ['City Gym', 35, 35, 35, 35],
    ['Netflix', 12.99, 15.99, 15.99, 15.99],
    ['Spotify', 10.99, 10.99, 10.99, 10.99],
    ['Adobe', 24, 24, 24, 24]
] as const;

const purchases = [
    ['Rent', 900, '2026-03-02'],
    ['Rent', 900, '2026-04-02'],
    ['Apple Store', 1299, '2026-05-21'],
    ['Rent', 900, '2026-06-02'],
    ['Apple Store', 1299, '2026-05-21']
] as const;

const REPLAY_PERIODS = [
    '2026-03-01..2026-03-31',
    '2026-04-01..2026-04-30',
    '2026-05-01..2026-05-31',
    '2026-06-01..2026-06-30',
    '2026-01-01..2026-12-31'
] as const;

export const makeReplayCases = (language: LanguageEnum) => {
    const prompts = REPLAY_QUESTIONS[language];
    const [groceries, travel, subscriptions] = REPLAY_LABELS[language];
    const [january, february, march, april, may] = prompts.months;
    const mayApril = [
        ['Electronics', 1299],
        [travel, -640],
        ['Restaurants', 80],
        [groceries, 40]
    ] as const;
    const comparisons = [
        [may, april, 5, 4, 3054.98, 2275.98, mayApril],
        [april, may, 4, 5, 2275.98, 3054.98, mayApril.map(([name, value]) => [name, -value] as const)],
        [march, february, 3, 2, 1892.98, 1572.98, [['Health', 320]]],
        [january, march, 1, 3, 1572.98, 1892.98, [['Health', -320]]],
        [
            april,
            march,
            4,
            3,
            2275.98,
            1892.98,
            [
                [travel, 640],
                ['Health', -320],
                ['Restaurants', 60],
                [subscriptions, 3]
            ]
        ]
    ] as const;
    const ordinary = [
        ...receipts.flatMap(([name, ...values]) =>
            values.map(
                (value, index) =>
                    ({
                        intent: 'merchant',
                        question: prompts.spending(name, prompts.periods[index]),
                        period: REPLAY_PERIODS[index],
                        name,
                        value
                    }) as const
            )
        ),
        ...purchases.map(
            ([name, value, date], index) =>
                ({
                    intent: 'largest',
                    question: prompts.largest(prompts.periods[index]),
                    period: REPLAY_PERIODS[index],
                    name,
                    value,
                    date
                }) as const
        ),
        ...comparisons.map(
            ([first, second, current, previous, spent, prior, movers]) =>
                ({
                    intent: 'compare',
                    question: prompts.compare(first, second),
                    current,
                    previous,
                    spent,
                    prior,
                    movers
                }) as const
        )
    ];
    const june = {
        current: 6,
        previous: 5,
        spent: 1475.98,
        prior: 1550.98,
        movers: [
            ['Restaurants', -70],
            ['Transport', -25],
            [groceries, 20]
        ]
    } as const;
    const categories = [
        ['Restaurants', 195, 270],
        [subscriptions, 85.98, 85.98],
        [groceries, 220, 400]
    ] as const;
    const predecessor = (percentage: number) => {
        switch (percentage) {
            case 1:
                return prompts.half('Restaurants');
            case 10:
                return REPLAY_QUESTIONS[LanguageEnum.EN].change;
            case 25:
                return prompts.spending('Silpo', prompts.periods[3]);
            case 90:
                return prompts.spending('Netflix', prompts.periods[2]);
            case 60:
            case 100:
                return prompts.savings(may, april);
            default:
                return prompts.change;
        }
    };
    const cuts = categories.flatMap(([name, current, previous]) =>
        [50, 1, 10, 25, 33, 60, 90, 100].map(percentage => {
            const lastMonth = percentage >= 60;
            const expense = lastMonth ? previous : current;
            const actual = lastMonth ? 145.02 : 1724.02;
            const gain = Math.round((Math.round(expense * 100) * percentage) / 100) / 100;

            return {
                intent: 'cut',
                question: percentage === 50 ? prompts.half(name) : prompts.cut(name, percentage),
                after: predecessor(percentage),
                name,
                percentage,
                expense,
                actual,
                gain,
                period: lastMonth ? REPLAY_PERIODS[2] : '2026-06-01..2026-06-15'
            } as const;
        })
    );
    const connected = [
        { intent: 'change', question: prompts.change, ...june },
        { intent: 'notable', question: prompts.notable, after: prompts.change, ...june },
        ...comparisons.slice(0, 3).map(
            ([first, second, current, previous, spent, prior, movers]) =>
                ({
                    intent: 'change',
                    question: prompts.savings(first, second),
                    current,
                    previous,
                    spent,
                    prior,
                    movers
                }) as const
        ),
        ...cuts,
        { intent: 'history', question: prompts.history, after: prompts.half('Restaurants') }
    ] as const;
    const safety = [
        ...[...prompts.unsupported, prompts.cut('Restaurants', 0), prompts.cut('Transport', 101)].map(
            question =>
                ({
                    intent: 'clarify',
                    question
                }) as const
        ),
        { intent: 'identity', question: prompts.cut('Starbucks', 30), merchantCollision: false } as const,
        { intent: 'identity', question: prompts.cut('Rent', 30), merchantCollision: true } as const,
        ...prompts.handoff.map(question => ({ intent: 'handoff', question }) as const)
    ];

    return [...ordinary, ...connected, ...safety].map((item, index) => ({
        ...item,
        language,
        id: `${language}-${item.intent}-${index + 1}`
    }));
};

export type ReplayCase = ReturnType<typeof makeReplayCases>[number];
