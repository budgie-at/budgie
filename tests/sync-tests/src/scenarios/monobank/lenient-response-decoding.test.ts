import { CashbackTypeEnum, MonobankClient, MonobankSyncService, SyncAccountTypeEnum, SyncInvalidResponseError } from '@budgie/sync';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import { HttpResponse, http } from 'msw';

import { buildMonobank, monobankStub, TestLayer } from '../../harness';
import { mockServer } from '../../harness/scenario/mock-server';

import type { JsonBodyType } from 'msw';

const STATEMENT_ENDPOINT = 'https://api.monobank.ua/personal/statement/:account/:from/:to';

const mockClientInfo = (body: JsonBodyType): void => {
    mockServer.use(http.get('https://api.monobank.ua/personal/client-info', () => HttpResponse.json(body)));
};

describe('monobank/lenient-response-decoding', () => {
    it.effect('maps an unknown account type and cashback type instead of failing', () =>
        Effect.gen(function* () {
            mockClientInfo({
                name: 'Test',
                accounts: [{ id: 'mono-new', currencyCode: 980, balance: 100, creditLimit: 0, type: 'diamond', cashbackType: 'Bitcoin' }]
            });

            const accounts = yield* new MonobankClient('test-token', 0).getAccounts;

            expect(accounts).toHaveLength(1);
            expect(accounts[0]?.type).toBe(SyncAccountTypeEnum.UNKNOWN);
            expect(accounts[0]?.cashbackType).toBe(CashbackTypeEnum.NONE);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('accepts accounts without cashbackType, iban, sendId and maskedPan', () =>
        Effect.gen(function* () {
            mockClientInfo({
                clientId: 'c1',
                accounts: [{ id: 'mono-bare', currencyCode: 980, balance: 5000, creditLimit: 1000, type: 'fop' }]
            });

            const client = new MonobankClient('test-token', 0);
            const accounts = yield* client.getAccounts;

            expect(accounts[0]).toMatchObject({ id: 'mono-bare', balance: 50, creditLimit: 10, type: SyncAccountTypeEnum.FOP });
            expect(accounts[0]?.iban).toBeUndefined();
            expect(yield* client.getJars()).toEqual([]);
            expect(yield* client.getClientName()).toBe('');
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('skips an account without a credit limit instead of counting the credit as own money', () =>
        Effect.gen(function* () {
            mockClientInfo({
                name: 'Test',
                accounts: [buildMonobank.account({ id: 'good' }), { id: 'no-limit', currencyCode: 980, balance: 500_000, type: 'black' }]
            });

            const accounts = yield* new MonobankClient('test-token', 0).getAccounts;

            expect(accounts.map(account => account.id)).toEqual(['good']);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('does not offer an account whose currency has no instrument', () =>
        Effect.gen(function* () {
            const monobankSyncService = yield* MonobankSyncService;
            mockClientInfo({
                name: 'Test',
                accounts: [
                    buildMonobank.account({ id: 'mono-uah' }),
                    buildMonobank.account({ id: 'mono-huf', currencyCode: 348 }),
                    buildMonobank.account({ id: 'mono-unknown', currencyCode: 999 })
                ]
            });

            const previews = yield* monobankSyncService.fetchAccountsPreview('test-token');

            expect(previews.map(preview => preview.externalId)).toEqual(['mono-uah']);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('skips one malformed account and keeps the good ones', () =>
        Effect.gen(function* () {
            mockClientInfo({
                name: 'Test',
                accounts: [
                    buildMonobank.account({ id: 'good-1' }),
                    { id: 'broken', currencyCode: 'UAH', balance: null },
                    buildMonobank.account({ id: 'good-2' })
                ],
                jars: [buildMonobank.jar({ id: 'jar-ok' }), { nope: true }]
            });

            const client = new MonobankClient('test-token', 0);
            const accounts = yield* client.getAccounts;
            const jars = yield* client.getJars();

            expect(accounts.map(account => account.id)).toEqual(['good-1', 'good-2']);
            expect(jars.map(jar => jar.id)).toEqual(['jar-ok']);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('ignores unknown statement fields and fills defaults for optional ones', () =>
        Effect.gen(function* () {
            mockServer.use(
                http.get(STATEMENT_ENDPOINT, () =>
                    HttpResponse.json([
                        { id: 'tx-new', time: 1_700_000_000, amount: -2500, balance: 10_000, currencyCode: 980, futureField: { nested: 1 } }
                    ])
                )
            );

            const transactions = yield* new MonobankClient('test-token', 0).getTransactions('mono-card', 1_700_000_000 - 60);

            expect(transactions).toHaveLength(1);
            expect(transactions[0]).toMatchObject({
                id: 'tx-new',
                amount: -25,
                operationAmount: 0,
                mcc: 0,
                hold: false,
                description: ''
            });
            expect(transactions[0]?.operationCurrencyCode).toBeUndefined();
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('reports the failing field paths without response values when a statement is unusable', () =>
        Effect.gen(function* () {
            mockServer.use(http.get(STATEMENT_ENDPOINT, () => HttpResponse.json([{ id: 'tx-1', amount: 'secret-value' }])));

            const error = yield* Effect.flip(new MonobankClient('test-token', 0).getTransactions('mono-card', 1_700_000_000));

            expect(error).toBeInstanceOf(SyncInvalidResponseError);
            expect(error.message).toContain('.0.amount');
            expect(error.message).not.toContain('secret-value');
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps stubbed client-info working through the stub helper', () =>
        Effect.gen(function* () {
            monobankStub.clientInfo(buildMonobank.clientInfoWith(['mono-1']));

            const accounts = yield* new MonobankClient('test-token', 0).getAccounts;

            expect(accounts.map(account => account.id)).toEqual(['mono-1']);
        }).pipe(Effect.provide(TestLayer))
    );
});
