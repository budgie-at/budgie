import { describe, expect, it } from 'bun:test';

import { FinanceChatToolEnum } from '../src/engine/enum/finance-chat-tool.enum';
import { hasSupportedFinanceScenario } from '../src/engine/utils/has-supported-finance-scenario.util';

const acceptsPrice = (question: string, price: number, baseCurrency = 'EUR') =>
    hasSupportedFinanceScenario(FinanceChatToolEnum.MONEY_CHECK, { price }, { question, baseCurrency });

describe('hasSupportedFinanceScenario', () => {
    it.each([
        ['Can I afford 200?', 200],
        ['Can I afford a one-time fee of €200?', 200],
        ['Kann ich eine einmalige Gebühr von 200 € zahlen?', 200],
        ['Чи можу я зробити одноразовий платіж у 200 €?', 200],
        ['Puis-je faire un paiement unique de 200 € ?', 200],
        ['¿Puedo pagar una cuota única de 200 €?', 200],
        ['Can I afford a week in Rome for €1,500?', 1500],
        ['Can I afford a day trip for €100?', 100],
        ['Can I afford a €500 trip next week?', 500],
        ['Can I afford EUR 500 for a trip next week?', 500],
        ['Can I afford a €500 laptop this year?', 500],
        ["Can I afford a €500 Mother's Day gift?", 500],
        ['Kann ich mir nächste Woche eine Reise für 500 € leisten?', 500],
        ['Чи можу я витратити 500 € на подорож наступного тижня?', 500],
        ['Puis-je payer 500 € pour un voyage la semaine prochaine ?', 500],
        ['¿Puedo pagar 500 € por un viaje la próxima semana?', 500],
        ['Can I afford a €1,500 holiday in August?', 1500],
        ['Can I afford €1,500 in 6 months?', 1500],
        ['Kann ich mir ein Fahrrad für 800 € leisten?', 800],
        ['Can I afford a PS5 for €500?', 500],
        ['Can I afford an iPhone for €900?', 900],
        ['Can I afford an iPhone - €900?', 900],
        ['Can I afford an €800 bike?', 800],
        ['Can I afford 200eur?', 200],
        ['EUR 1 200,50?', 1200.5]
    ] as const)('accepts a current balance comparison for %s', (question, amount) => {
        expect(acceptsPrice(question, amount)).toBe(true);
    });

    it.each([
        ['USD', '$'],
        ['EUR', '€'],
        ['GBP', '£'],
        ['JPY', '¥'],
        ['CHF', 'CHF'],
        ['CAD', 'C$'],
        ['AUD', 'A$'],
        ['NZD', 'NZ$'],
        ['CNY', '¥'],
        ['INR', '₹'],
        ['SEK', 'kr'],
        ['NOK', 'kr'],
        ['DKK', 'kr'],
        ['SGD', 'S$'],
        ['HKD', 'HK$'],
        ['KRW', '₩'],
        ['MXN', 'MX$'],
        ['BRL', 'R$'],
        ['ZAR', 'R'],
        ['RUB', '₽'],
        ['TRY', '₺'],
        ['PLN', 'zł'],
        ['THB', '฿'],
        ['IDR', 'Rp'],
        ['MYR', 'RM'],
        ['PHP', '₱'],
        ['CZK', 'Kč'],
        ['ILS', '₪'],
        ['CLP', 'CLP$'],
        ['AED', 'د.إ'],
        ['SAR', '﷼'],
        ['ARS', 'ARS$'],
        ['UAH', '₴']
    ] as const)('accepts the configured %s symbol before and after the price', (baseCurrency, baseCurrencySymbol) => {
        for (const price of [`${baseCurrencySymbol}200`, `200 ${baseCurrencySymbol}`]) {
            const ask = { question: `Can I afford ${price}?`, baseCurrency, baseCurrencySymbol };

            expect(hasSupportedFinanceScenario(FinanceChatToolEnum.MONEY_CHECK, { price: 200 }, ask)).toBe(true);
        }
    });

    it.each([
        ['CNY', '¥', 'JPY'],
        ['NOK', 'kr', 'SEK'],
        ['CAD', 'C$', 'USD'],
        ['USD', '$', 'CAD'],
        ['EUR', '€', 'PEN'],
        ['USD', '$', 'CUP'],
        ['EUR', '€', 'ALL'],
        ['ZAR', 'R', 'R$']
    ] as const)('rejects foreign units for %s (%s) when the price specifies %s', (baseCurrency, baseCurrencySymbol, foreign) => {
        for (const price of [`${foreign} 200`, `200 ${foreign}`]) {
            const ask = { question: `Can I afford ${price}?`, baseCurrency, baseCurrencySymbol };

            expect(hasSupportedFinanceScenario(FinanceChatToolEnum.MONEY_CHECK, { price: 200 }, ask)).toBe(false);
        }
    });

    it.each([
        ['Can I afford a €20 gel manicure?', 20, 'EUR', '€'],
        ['Can I afford a €10 pen?', 10, 'EUR', '€'],
        ['Can I afford a $25 cup?', 25, 'USD', '$'],
        ['Can I afford €500 all at once?', 500, 'EUR', '€']
    ] as const)('keeps ordinary words after a price in %s', (question, price, baseCurrency, baseCurrencySymbol) => {
        const ask = { question, baseCurrency, baseCurrencySymbol };

        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.MONEY_CHECK, { price }, ask)).toBe(true);
    });

    it.each([
        ['Can I afford it in 6 months?', 6],
        ['Can I afford €1,500 in 6 months?', 6],
        ['Can I afford 5 tickets?', 5],
        ['Can I afford €5 a month?', 5],
        ['Can I afford €300 for 12 months?', 300],
        ['Can I pay €300 over 12 months?', 300],
        ['Kann ich 300 € für 12 Monate zahlen?', 300],
        ['Kann ich 300 € über 12 Monate zahlen?', 300],
        ['Чи можу я платити 300 € протягом 12 місяців?', 300],
        ['Чи вистачить 300 € на 12 місяців?', 300],
        ['Puis-je payer 300 € pendant 12 mois ?', 300],
        ['Puis-je payer 300 € sur 12 mois ?', 300],
        ['¿Puedo pagar 300 € durante 12 meses?', 300],
        ['¿Puedo pagar 300 € por 12 meses?', 300],
        ['¿Puedo financiar 300 € a 12 meses?', 300],
        ['Can I afford €500 a week?', 500],
        ['Puis-je payer 500 € par semaine ?', 500],
        ['Kann ich 500 € pro Woche zahlen?', 500],
        ['Чи можу я витрачати 500 € на тиждень?', 500],
        ['¿Puedo pagar 500 € a la semana?', 500],
        ['Can I afford €1,500 / month?', 1500],
        ['What about 200usd?', 200],
        ['What about usd 200?', 200],
        ['What about $200?', 200],
        ['Can I afford 5 million euros?', 5],
        ['Can I afford €5 million?', 5],
        ['Can I afford €5-million?', 5],
        ['Can I afford €5k?', 5],
        ['Can I afford €5e6?', 5],
        ['Can I afford €5 or €10?', 5],
        ['Can I afford -€200?', 200],
        ['Can I afford - €900?', 900],
        ['Can I afford an iPhone for -€900?', 900],
        ['Can I afford an iPhone for −€900?', 900],
        ['Can I afford €20 GEL?', 20],
        ['Can I afford €500 USD?', 500],
        ['Can I afford 10%?', 10],
        ['Can I afford this in 2027?', 2027]
    ] as const)('rejects a fabricated or ambiguous price for %s', (question, amount) => {
        expect(acceptsPrice(question, amount)).toBe(false);
    });

    it.each([
        ['What about 200usd?', 200, 'USD', 'EUR'],
        ['Can I afford CA$200?', 200, 'CAD', 'USD'],
        ['Can I afford ¥20000?', 20000, 'JPY', 'EUR'],
        ['Can I afford 900 euros?', 900, 'EUR', 'USD'],
        ['Kann ich mir ein Fahrrad für 800 Euro leisten?', 800, 'EUR', 'USD'],
        ['Чи можу я дозволити собі ноутбук за 20000 грн?', 20000, 'UAH', 'EUR'],
        ['Чи можу я дозволити собі ноутбук за 20000 гривень?', 20000, 'UAH', 'EUR'],
        ['Can I afford 500 pounds?', 500, 'GBP', 'EGP'],
        ['Can I afford 500 yen?', 500, 'JPY', 'CNY'],
        ['Can I afford 500 dollars?', 500, 'USD', 'CAD'],
        ['Kann ich mir 500 Franken leisten?', 500, 'CHF', 'EUR'],
        ['Puis-je payer 500 yens ?', 500, 'JPY', 'EUR'],
        ['¿Puedo pagar 500 libras?', 500, 'GBP', 'EUR'],
        ['Puis-je payer 500 dollars ?', 500, 'USD', 'EUR'],
        ['¿Puedo pagar 500 dólares?', 500, 'USD', 'EUR']
    ] as const)('matches the stated currency in %s only to its own base currency', (question, price, currency, foreign) => {
        expect(acceptsPrice(question, price, currency)).toBe(true);
        expect(acceptsPrice(question, price, foreign)).toBe(false);
    });

    it.each([
        ['Can I afford 500 dollars (USD)?', 'Can I afford 500 dollars (CAD)?', 'USD'],
        ['Can I afford 500 pounds GBP?', 'Can I afford 500 pounds EGP?', 'GBP'],
        ['Can I afford a 500 dollar phone?', 'Can I afford a 500 Canadian dollar phone?', 'USD'],
        ['Can I afford 500 dollars this month?', 'Can I afford 500 Canadian dollars this month?', 'USD'],
        ['Kann ich mir ein Handy für 500 Franken kaufen?', 'Kann ich mir ein Handy für 500 CFA-Franken kaufen?', 'CHF'],
        ['Чи можу я витратити 500 доларів цього місяця?', 'Чи можу я витратити 500 доларів Канади цього місяця?', 'USD'],
        ['Puis-je payer 500 dollars ce mois-ci ?', 'Puis-je payer 500 dollars canadiens ce mois-ci ?', 'USD'],
        ['¿Puedo pagar 500 dólares este mes?', '¿Puedo pagar 500 dólares canadienses este mes?', 'USD']
    ] as const)('accepts ordinary wording in %s without dropping a foreign currency qualifier', (ordinary, foreign, baseCurrency) => {
        expect(acceptsPrice(ordinary, 500, baseCurrency)).toBe(true);
        expect(acceptsPrice(foreign, 500, baseCurrency)).toBe(false);
    });

    it('recognizes a savings duration question with a named Swiss franc target and no deadline', () => {
        const ask = { question: 'Wie lange dauert es, bis ich 10.000 Franken gespart habe?', baseCurrency: 'CHF' };

        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 10000 }, ask)).toBe(true);
        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 10000, months: 12 }, ask)).toBe(false);
    });

    it.each([
        ['Can I afford 500 Egyptian pounds?', 'GBP'],
        ['Can I afford 500 Canadian dollars?', 'USD'],
        ['Puis-je payer 500 dollars canadiens ?', 'USD'],
        ['¿Puedo pagar 500 libras egipcias?', 'GBP'],
        ['Чи можу я витратити 500 доларів США?', 'CAD'],
        ['Kann ich mir 500 CFA-Franken leisten?', 'CHF']
    ] as const)('does not treat a qualified foreign currency as a bare noun in %s', (question, currency) => {
        expect(acceptsPrice(question, 500, currency)).toBe(false);
    });

    it.each([
        ['Скільки потрібно відкладати щомісяця, щоб накопичити 20 000 гривень за 12 місяців?', 'UAH', 20000],
        ['Wie kann ich 500 Franken in 12 Monaten sparen?', 'CHF', 500],
        ['Can I save 500 pounds in 12 months?', 'GBP', 500]
    ] as const)('keeps the duration after a named currency in %s', (question, baseCurrency, target) => {
        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target, months: 12 }, { question, baseCurrency })).toBe(
            true
        );
    });

    it('keeps a price before a calendar date without inventing a savings deadline', () => {
        const ask = { question: 'Can I afford 500 pounds by August?', baseCurrency: 'GBP' };

        expect(acceptsPrice(ask.question, 500, ask.baseCurrency)).toBe(true);
        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 500 }, ask)).toBe(false);
    });

    it('does not silently drop a foreign qualifier on a recurring deposit', () => {
        const ask = { question: 'Can I save 500 Canadian dollars a month to reach $10,000?', baseCurrency: 'USD' };

        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 10000, monthly: 500 }, ask)).toBe(false);
    });

    it.each(['month', 'Monat', 'місяць', 'міс', 'mois', 'mes'])('binds a slash before %s to a monthly contribution', period => {
        for (const separator of ['/', ' / ']) {
            const amount = `200 EUR${separator}${period}`;
            const ask = { question: `€10,000, ${amount}`, baseCurrency: 'EUR' };

            expect(acceptsPrice(amount, 200)).toBe(false);
            expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 10000, monthly: 200 }, ask)).toBe(true);
            expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 10000 }, ask)).toBe(false);
        }
    });

    it('does not truncate a hyphenated magnitude in the base currency', () => {
        expect(acceptsPrice('Can I afford a $5-million house?', 5, 'USD')).toBe(false);
    });

    it.each(['€500', '200', '900 euros', 'CA$200', '€5k', '$5-million', '€5 million'])('rejects a money check that drops %s', price => {
        const ask = { question: `Can I afford ${price}?`, baseCurrency: 'EUR' };

        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.MONEY_CHECK, {}, ask)).toBe(false);
    });

    it('keeps general money checks available without a price', () => {
        const ask = { question: 'How am I doing financially?', baseCurrency: 'EUR' };

        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.MONEY_CHECK, {}, ask)).toBe(true);
        expect(acceptsPrice(ask.question, 500)).toBe(false);
    });

    it.each([
        'Can I save every month €100?',
        'Can I save €100 every month?',
        'Kann ich jeden Monat €100 sparen?',
        'Чи можу я заощаджувати щомісяця €100?',
        'Puis-je épargner 100 € chaque mois ?',
        '¿Puedo ahorrar 100 € cada mes?'
    ])('does not use a recurring contribution as the target in %s', question => {
        const ask = { question, baseCurrency: 'EUR' };

        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 100 }, ask)).toBe(false);
    });

    it.each([
        'Can I afford a monthly payment of €200?',
        'Kann ich eine monatliche Rate von 200 € zahlen?',
        'Kann ich eine tägliche Gebühr von 200 € zahlen?',
        'Kann ich eine wöchentliche Rate von 200 € zahlen?',
        'Kann ich eine vierteljährliche Gebühr von 200 € zahlen?',
        'Kann ich eine jährliche Gebühr von 200 € zahlen?',
        'Чи можу я робити щомісячний платіж у 200 €?',
        'Чи можу я робити щоденний платіж у 200 €?',
        'Чи можу я робити щотижневий платіж у 200 €?',
        'Чи можу я робити щоквартальний платіж у 200 €?',
        'Чи можу я робити щорічний платіж у 200 €?',
        'Puis-je payer un abonnement mensuel de 200 € ?',
        'Puis-je payer un tarif quotidien de 200 € ?',
        'Puis-je payer un abonnement hebdomadaire de 200 € ?',
        'Puis-je payer un abonnement trimestriel de 200 € ?',
        'Puis-je payer un abonnement annuel de 200 € ?',
        '¿Puedo pagar una cuota mensual de 200 €?',
        '¿Puedo pagar una cuota diaria de 200 €?',
        '¿Puedo pagar una cuota semanal de 200 €?',
        '¿Puedo pagar una cuota anual de 200 €?',
        'Can I afford €200 every 3 months?',
        'Can I afford €200 every other month?',
        'Kann ich mir 200 € alle drei Monate leisten?',
        'Чи можу я платити 200 € кожні 3 місяці?',
        'Чи можу я платити 200 € раз на 3 місяці?',
        'Puis-je payer 200 € tous les trois mois ?',
        '¿Puedo pagar 200 € cada tres meses?',
        'Can I afford €200 quarterly?',
        'Can I afford €200 / quarter?',
        'Kann ich mir 200 € pro Quartal leisten?',
        'Можу витрачати 200 € щокварталу?',
        'Puis-je payer 200 € par trimestre ?',
        '¿Puedo pagar una cuota trimestral de 200 €?',
        'Can I afford €200 a week for childcare?',
        'Can I afford €200 biweekly?',
        'Can I afford a fortnightly payment of €200?',
        'Can I afford a weekly payment of €200?',
        'Can I pay every week for €200?',
        'Can I afford €200 per week?',
        'Can I afford €200 each week?',
        'Can I afford €200 every week?',
        'Can I afford €200/yr?',
        'Can I afford an annual fee of €200?',
        'Kann ich jede Woche 200 € zahlen?',
        'Можу витрачати 200 € щотижня?',
        'Puis-je payer 200 € chaque semaine ?',
        'Can I afford €200 extra each day?',
        'Can I afford a yearly fee of €200?',
        'Can I save €200 annually?',
        'Kann ich mir 200 € pro Woche leisten?',
        'Можу витрачати 200 € на день?',
        'Puis-je payer 200 € par an ?',
        '¿Puedo pagar 200 € cada semana?'
    ])('does not silently turn an unsupported recurring amount into a one-time amount in %s', question => {
        const ask = { question, baseCurrency: 'EUR' };

        expect(acceptsPrice(question, 200)).toBe(false);
        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 200 }, ask)).toBe(false);
    });

    it.each([
        ['€1 Mio.', 1, 'EUR'],
        ['€2 Mrd.', 2, 'EUR'],
        ['€3 Tsd.', 3, 'EUR'],
        ['€4 mln', 4, 'EUR'],
        ['₴20к', 20, 'UAH'],
        ['₴20 тис.', 20, 'UAH']
    ] as const)('rejects a truncated scale in %s', (question, price, baseCurrency) => {
        expect(acceptsPrice(question, price, baseCurrency)).toBe(false);
        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.MONEY_CHECK, {}, { question, baseCurrency })).toBe(false);
    });

    it.each([
        'What should I change to save €200 more a month?',
        'Wie spare ich 200 € mehr pro Monat?',
        'Як заощаджувати на 200 € більше щомісяця?',
        'Comment économiser 200 € de plus par mois ?',
        '¿Cómo ahorrar 200 € más al mes?'
    ])('allows a factual overview without treating the recurring change as a price or target in %s', question => {
        const ask = { question, baseCurrency: 'EUR' };

        expect(acceptsPrice(question, 200)).toBe(false);
        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 200 }, ask)).toBe(false);
        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.MONEY_CHECK, {}, ask)).toBe(true);
    });

    it.each([
        ['Can I save €5000 for a car?', true],
        ['Can I save €5000 by August?', false],
        ['Kann ich 5000 € für ein Auto sparen?', true],
        ['Kann ich 5000 € bis August sparen?', false],
        ['Чи накопичу 5000 € на авто?', true],
        ['Чи накопичу 5000 € до серпня?', false],
        ['Puis-je économiser 5000 € pour une voiture ?', true],
        ['Puis-je économiser 5000 € avant août ?', false],
        ['¿Puedo ahorrar 5000 € para un coche?', true],
        ['¿Puedo ahorrar 5000 € para las vacaciones?', true],
        ['¿Puedo ahorrar 5000 € para mi boda?', true],
        ['¿Puedo ahorrar 5000 € para el coche?', true],
        ['¿Puedo ahorrar 5000 € para comprar un coche?', true],
        ['¿Puedo ahorrar 5000 € para agosto?', false],
        ['¿Puedo ahorrar 5000 € para el próximo mes?', false]
    ] as const)('distinguishes a savings purpose from a deadline in %s', (question, acceptsTargetOnly) => {
        const ask = { question, baseCurrency: 'EUR' };

        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 5000 }, ask)).toBe(acceptsTargetOnly);
    });

    it.each([
        'Can I save €1,200 in 12 months?',
        'Kann ich in 12 Monaten 1.200 € sparen?',
        'Чи накопичу €1 200 за 12 місяців?',
        'Puis-je économiser 1 200 € en 12 mois ?',
        '¿Puedo ahorrar 1200 € en 12 meses?'
    ])('requires the stated savings deadline in %s', question => {
        const ask = { question, baseCurrency: 'EUR' };

        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 1200, months: 12 }, ask)).toBe(true);
        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 1200 }, ask)).toBe(false);
        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 1200, months: 6 }, ask)).toBe(false);
    });

    it.each([
        ['How much should I save each month to have €10,000 in 12 months?', 10000, 12],
        ['Wie viel muss ich monatlich sparen, um in 12 Monaten 10.000 € zu haben?', 10000, 12],
        ['Скільки потрібно відкладати щомісяця, щоб накопичити 10 000 € за 12 місяців?', 10000, 12],
        ['Combien dois-je épargner chaque mois pour avoir 10 000 € dans 12 mois ?', 10000, 12],
        ['¿Cuánto debo ahorrar al mes para tener 10.000 € en 12 meses?', 10000, 12],
        ['Can I save €10,000 in 12 months by saving two hundred each month?', 10000, 12],
        ['Wie viel bleibt, wenn ich jeden Monat hundert Euro spare und in 12 Monaten 10.000 € brauche?', 10000, 12],
        ['Чи накопичу 10 000 € за 12 місяців, якщо відкладатиму сто євро щомісяця?', 10000, 12],
        ['Puis-je avoir 10 000 € dans 12 mois en épargnant cent euros par mois ?', 10000, 12],
        ['¿Puedo ahorrar 10.000 € en 12 meses ahorrando cien euros al mes?', 10000, 12],
        ['How much money should I save each month for €5,000 in 10 months?', 5000, 10],
        ['How much would I have to save each month to have €5,000 in 10 months?', 5000, 10],
        ['Wie viel Geld muss ich monatlich sparen, um in 10 Monaten 5000 € zu haben?', 5000, 10],
        ['¿Cuánto dinero debo ahorrar al mes para tener 5000 € en 10 meses?', 5000, 10]
    ] as const)('computes only the required contribution from the target and deadline in %s', (question, target, months) => {
        const ask = { question, baseCurrency: 'EUR' };
        const input = { target, months };

        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, input, ask)).toBe(true);
        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { ...input, monthly: 500 }, ask)).toBe(false);
        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { ...input, months: 6 }, ask)).toBe(false);
        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { ...input, target: 2000 }, ask)).toBe(false);
        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target }, ask)).toBe(false);
        expect(acceptsPrice(question, target)).toBe(false);
    });

    it.each([
        'How much should I save each month to have €10,000 in 12 months if I already save €300 per month?',
        'How much should I save each month to have €10,000 by August?'
    ])('does not drop a numeric deposit or invent a deadline in %s', question => {
        const ask = { question, baseCurrency: 'EUR' };

        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 10000, months: 12 }, ask)).toBe(false);
        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 10000, months: 12, monthly: 100 }, ask)).toBe(false);
    });

    it.each([
        'How long until I have €10,000 in savings?',
        "How long until I've saved €10,000?",
        'How long until I’ve saved €10,000?',
        'How long before I have €10,000?',
        'How long until I can save €10,000?',
        'How long before I reach €10,000?',
        'Wie lange dauert es, bis ich 10.000 € gespart habe?',
        'Скільки місяців потрібно, щоб накопичити 10000 €?',
        'Combien de mois pour épargner 10 000 € ?',
        '¿Cuántos meses necesito para ahorrar 10000 €?'
    ])('accepts a request to compute the duration without inventing months for %s', question => {
        const ask = { question, baseCurrency: 'EUR' };

        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 10000 }, ask)).toBe(true);
        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 10000, months: 6 }, ask)).toBe(false);
    });

    it.each([
        'How many months will it take to save €10,000 at €250 a month?',
        'How long until I have €10,000 by saving €250 per month?',
        'What month will I reach €10,000 if I save €250 a month?',
        'In wie vielen Monaten habe ich 10.000 € bei 250 € im Monat?',
        'How long to save €10,000 by putting away €250 a month?'
    ])('keeps the monthly contribution when computing the arrival date for %s', question => {
        const ask = { question, baseCurrency: 'EUR' };
        const input = { target: 10000, monthly: 250 };

        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, input, ask)).toBe(true);
        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 10000 }, ask)).toBe(false);
        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { ...input, months: 12 }, ask)).toBe(false);
    });

    it.each([
        'How many months do I need to save €10,000 by August?',
        'How long until I have €10,000 if I need it in six months?',
        'How long before I reach €10,000 if I need it by August?',
        'How long until I’ve saved €10,000 if I need it before Christmas?',
        'When will I have €10,000 if I need it by August?',
        'Wie viele Monate brauche ich, um bis August 10.000 € zu sparen?',
        'Kann ich 10.000 € sparen, bis ich umziehe?',
        '¿Cuántos meses necesito para ahorrar 10000 € para agosto?'
    ])('still checks an explicit deadline within an arrival question for %s', question => {
        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 10000 }, { question, baseCurrency: 'EUR' })).toBe(
            false
        );
    });

    it('distinguishes the monthly deposit and the target even when the deposit comes first', () => {
        const ask = { question: 'If I save €300 a month, when will I have €10,000 in savings?', baseCurrency: 'EUR' };

        expect(acceptsPrice(ask.question, 10000)).toBe(false);
        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.MONEY_CHECK, {}, ask)).toBe(false);
        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 10000, monthly: 300 }, ask)).toBe(true);
        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 300, monthly: 10000 }, ask)).toBe(false);
        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 10000 }, ask)).toBe(false);
    });

    it.each([
        'Kann ich in sechs Monaten 1200 € sparen?',
        'Чи накопичу 1200 € за шість місяців?',
        'Puis-je économiser 1200 € en six mois ?',
        '¿Puedo ahorrar 1200 € en seis meses?'
    ])('does not drop a spelled-out savings deadline in %s', question => {
        const ask = { question, baseCurrency: 'EUR' };

        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 1200 }, ask)).toBe(false);
    });

    it.each(['by August', 'until August', 'in six months', 'by 2027-01-15', 'in 2 years'])(
        'does not silently ignore or invent a duration for %s',
        deadline => {
            const ask = { question: `Can I save €1,200 ${deadline}?`, baseCurrency: 'EUR' };

            expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 1200 }, ask)).toBe(false);
            expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 1200, months: 2 }, ask)).toBe(false);
        }
    );
});
