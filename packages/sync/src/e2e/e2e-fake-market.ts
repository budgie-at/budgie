import { CurrencyEnum } from '@budgie/contracts';

import type { E2eFakeRoutesType } from './interface/e2e-fake-routes.type';

const MILLISECONDS_PER_SECOND = 1000;
const MILLISECONDS_PER_DAY = 86_400_000;
const SECONDS_PER_DAY = 86_400;
const E2E_CRYPTO_PRICE = 100;
const E2E_EURO_USDT_PRICE = 1.08;
const EURO_USDT_SYMBOL_PATTERN = /[?&]symbol=EURUSDT(?:&|$)/u;
const E2E_CRYPTO_SWING = 0.03;
const E2E_CRYPTO_MARKET_CAP = 1_000_000;
const E2E_CRYPTO_VOLUME = 10_000;

const urlParam = (url: string, name: string): number => Number(new RegExp(`[?&]${name}=(\\d+)`, 'u').exec(url)?.[1]);

const dailyTimestamps = (fromMs: number, toMs: number): number[] => {
    const firstDayMs = Math.floor(fromMs / MILLISECONDS_PER_DAY) * MILLISECONDS_PER_DAY;

    return Array.from(
        { length: Math.max(Math.floor((toMs - firstDayMs) / MILLISECONDS_PER_DAY) + 1, 0) },
        (_day, index) => firstDayMs + index * MILLISECONDS_PER_DAY
    );
};

const priceAt = (timestampMs: number, basePrice = E2E_CRYPTO_PRICE): number =>
    Math.round(basePrice * (1 + E2E_CRYPTO_SWING * Math.sin(timestampMs / MILLISECONDS_PER_DAY)) * 100) / 100;

const coinGeckoMarketChart = (_body: string, url: string) => {
    const timestamps = dailyTimestamps(urlParam(url, 'from') * MILLISECONDS_PER_SECOND, urlParam(url, 'to') * MILLISECONDS_PER_SECOND);

    return {
        prices: timestamps.map(timestamp => [timestamp, priceAt(timestamp)]),
        market_caps: timestamps.map(timestamp => [timestamp, E2E_CRYPTO_MARKET_CAP]),
        total_volumes: timestamps.map(timestamp => [timestamp, E2E_CRYPTO_VOLUME])
    };
};

const binanceKlines = (_body: string, url: string) => {
    const basePrice = EURO_USDT_SYMBOL_PATTERN.test(url) ? E2E_EURO_USDT_PRICE : E2E_CRYPTO_PRICE;

    return dailyTimestamps(urlParam(url, 'startTime'), urlParam(url, 'endTime')).map(timestamp => [
        timestamp,
        String(priceAt(timestamp, basePrice))
    ]);
};

const E2E_SECURITIES = [
    { symbol: 'BGTX', currency: 'USD', shortname: 'Budgie Example', longname: 'Budgie Example Holdings', exchDisp: 'E2E Exchange' },
    { symbol: 'BGEU', currency: 'EUR', shortname: 'Budgie Euro', longname: 'Budgie Euro Fund', exchDisp: 'E2E Euronext' },
    { symbol: 'BGNP', currency: 'USD', shortname: 'Budgie Unpriced', longname: 'Budgie Unpriced Trust', exchDisp: 'E2E OTC' }
] as const;
const E2E_UNPRICED_SECURITY = 'BGNP';
const SEARCH_QUERY_PATTERN = /[?&]q=([^&#]*)/u;
const E2E_SECURITY_LATEST_CLOSE = 120;
const E2E_SECURITY_YEAR_AGO_CLOSE = 86;
const E2E_SECURITY_DAILY_VOLATILITY = 0.018;
const E2E_SECURITY_SEED = 2_038_894_064;
const E2E_SECURITY_HISTORY_DAYS = 366;
const E2E_SECURITY_SPLIT_DAYS_AGO = 30;
const E2E_SECURITY_DIVIDEND_DAYS_AGO = 15;
const E2E_SECURITY_DIVIDEND = 0.5;
const LEHMER_MULTIPLIER = 48_271;
const LEHMER_MODULUS = 2_147_483_647;
const NOISE_PER_DAY = 3;
const UNIFORM_SUM_MEAN = 1.5;
const UNIFORM_SUM_SCALE = 2;

const buildSecurityCloses = (): readonly number[] => {
    const noise = Array.from({ length: (E2E_SECURITY_HISTORY_DAYS - 1) * NOISE_PER_DAY }).reduce<number[]>(states => {
        states.push(((states.at(-1) ?? E2E_SECURITY_SEED) * LEHMER_MULTIPLIER) % LEHMER_MODULUS);

        return states;
    }, []);
    const walk = Array.from(
        { length: E2E_SECURITY_HISTORY_DAYS - 1 },
        (_day, day) =>
            (noise.slice(day * NOISE_PER_DAY, (day + 1) * NOISE_PER_DAY).reduce((sum, state) => sum + state / LEHMER_MODULUS, 0) -
                UNIFORM_SUM_MEAN) *
            UNIFORM_SUM_SCALE *
            E2E_SECURITY_DAILY_VOLATILITY
    ).reduce<number[]>(
        (steps, shock) => {
            steps.push((steps.at(-1) ?? 0) + shock);

            return steps;
        },
        [0]
    );
    const dailyDrift =
        ((walk.at(-1) ?? 0) - Math.log(E2E_SECURITY_YEAR_AGO_CLOSE / E2E_SECURITY_LATEST_CLOSE)) / (E2E_SECURITY_HISTORY_DAYS - 1);

    return walk.map((step, days) => Math.round(E2E_SECURITY_LATEST_CLOSE * Math.exp(step - dailyDrift * days) * 100) / 100);
};

let securityCloses: readonly number[] | undefined;

const getSecurityCloses = (): readonly number[] => {
    securityCloses ??= buildSecurityCloses();

    return securityCloses;
};

const yahooChart = (currency: string, isPriced: boolean) => () => {
    const todayNoonSeconds = Math.floor(Date.now() / MILLISECONDS_PER_DAY) * SECONDS_PER_DAY + SECONDS_PER_DAY / 2;
    const daysAgo = Array.from({ length: E2E_SECURITY_HISTORY_DAYS }, (_day, index) => E2E_SECURITY_HISTORY_DAYS - 1 - index);
    const splitDate = todayNoonSeconds - E2E_SECURITY_SPLIT_DAYS_AGO * SECONDS_PER_DAY;
    const dividendDate = todayNoonSeconds - E2E_SECURITY_DIVIDEND_DAYS_AGO * SECONDS_PER_DAY;
    const closes = isPriced ? getSecurityCloses() : [];

    return {
        chart: {
            result: [
                {
                    meta: { currency, ...(isPriced && { regularMarketPrice: E2E_SECURITY_LATEST_CLOSE }) },
                    timestamp: daysAgo.map(days => todayNoonSeconds - days * SECONDS_PER_DAY),
                    indicators: {
                        quote: [{ close: daysAgo.map(days => closes.at(days) ?? null) }]
                    },
                    events: {
                        splits: { [splitDate]: { date: splitDate, numerator: 2, denominator: 1, splitRatio: '2:1' } },
                        dividends: { [dividendDate]: { date: dividendDate, amount: E2E_SECURITY_DIVIDEND } }
                    }
                }
            ]
        }
    };
};

const YAHOO_ROUTES: E2eFakeRoutesType = [
    [
        'GET',
        /^\/v1\/finance\/search$/u,
        (_body, url) => {
            const query = decodeURIComponent((SEARCH_QUERY_PATTERN.exec(url)?.[1] ?? '').replaceAll('+', ' ')).toLowerCase();

            return {
                quotes: E2E_SECURITIES.filter(security =>
                    [security.symbol, security.shortname, security.longname].some(value => value.toLowerCase().includes(query))
                ).map(({ currency: _currency, ...quote }) => ({ ...quote, quoteType: 'EQUITY' }))
            };
        }
    ],
    ...E2E_SECURITIES.map(
        ({ symbol, currency }) =>
            ['GET', new RegExp(`^/v8/finance/chart/${symbol}$`, 'u'), yahooChart(currency, symbol !== E2E_UNPRICED_SECURITY)] as const
    )
];

export const MARKET_ROUTES_BY_HOST: ReadonlyArray<readonly [string, E2eFakeRoutesType]> = [
    ['query1.finance.yahoo.com', YAHOO_ROUTES],
    ['api.coingecko.com', [['GET', /^\/api\/v3\/coins\/[^/]+\/market_chart\/range$/u, coinGeckoMarketChart]]],
    ['data-api.binance.vision', [['GET', /^\/api\/v3\/klines$/u, binanceKlines]]],
    [
        'api.frankfurter.dev',
        [
            ['GET', /^\/v2\/currencies$/u, () => Object.values(CurrencyEnum).map(isoCode => ({ iso_code: isoCode }))],
            ['GET', /^\/v2\/rates$/u, () => []]
        ]
    ]
];
