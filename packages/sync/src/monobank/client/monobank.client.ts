import { getUnixTime } from 'date-fns/getUnixTime';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { BaseSyncProviderClient } from '../../core/client/base-sync-provider.client';
import { SyncProviderEnum } from '../../core/enum/sync-provider.enum';
import { summarizeSchemaIssues } from '../../core/utils/summarize-schema-issues.util';
import { MonobankAccountApiSchema, MonobankClientInfoApiSchema, MonobankJarApiSchema } from '../interface/monobank-client-info-api.schema';
import { MonobankStatementListApiSchema } from '../interface/monobank-statement-api.schema';
import { monobankAccountMapper } from '../mapper/monobank-account.mapper';
import { monobankJarMapper } from '../mapper/monobank-jar.mapper';
import { monobankTransactionMapper } from '../mapper/monobank-transaction.mapper';

import type { SyncProviderClientInterface } from '../../core/interface/sync-provider-client.interface';

interface DecodedClientInfo {
    readonly name: string;
    readonly accounts: ReturnType<typeof monobankAccountMapper>[];
    readonly jars: ReturnType<typeof monobankJarMapper>[];
}

export class MonobankClient extends BaseSyncProviderClient implements SyncProviderClientInterface {
    readonly getAccounts = Effect.gen({ self: this }, function* () {
        return (yield* this.fetchClientInfo()).accounts;
    }).pipe(Effect.withSpan('MonobankClient.getAccounts'));

    readonly getJars = Effect.fn('MonobankClient.getJars')(function* (this: MonobankClient) {
        return (yield* this.fetchClientInfo()).jars;
    });

    readonly getClientName = Effect.fn('MonobankClient.getClientName')(function* (this: MonobankClient) {
        return (yield* this.fetchClientInfo()).name;
    });

    readonly getTransactions = Effect.fn('MonobankClient.getTransactions')(function* (
        this: MonobankClient,
        accountId: string,
        from: number,
        to?: number
    ) {
        const now = yield* DateTime.nowAsDate;
        const statements = yield* this.fetchJson(
            MonobankStatementListApiSchema,
            `/personal/statement/${encodeURIComponent(accountId)}/${String(from)}/${String(to ?? getUnixTime(now))}`
        );

        return statements.map(statement => monobankTransactionMapper(statement, accountId));
    });

    protected override readonly provider = SyncProviderEnum.MONOBANK;
    protected override readonly baseUrl = 'https://api.monobank.ua';
    protected override readonly headers: Record<string, string>;
    protected override readonly retryBaseDelay: number;

    private cachedClientInfo: DecodedClientInfo | undefined;

    private readonly fetchClientInfo = Effect.fn('MonobankClient.fetchClientInfo')(function* (this: MonobankClient) {
        if (!isDefined(this.cachedClientInfo)) {
            const info = yield* this.fetchJson(MonobankClientInfoApiSchema, '/personal/client-info');
            const accounts = yield* this.decodeLeniently(MonobankAccountApiSchema, info.accounts ?? [], 'account');
            const jars = yield* this.decodeLeniently(MonobankJarApiSchema, info.jars ?? [], 'jar');

            this.cachedClientInfo = {
                name: info.name ?? '',
                accounts: accounts.map(monobankAccountMapper),
                jars: jars.map(monobankJarMapper)
            };
        }

        return this.cachedClientInfo;
    });

    private readonly decodeLeniently = Effect.fn('MonobankClient.decodeLeniently')(function* <S extends Schema.Decoder<unknown>>(
        this: MonobankClient,
        schema: S,
        items: readonly unknown[],
        label: string
    ) {
        const decoded: S['Type'][] = [];
        const skipped: string[] = [];

        for (const item of items) {
            const result = yield* Schema.decodeUnknownEffect(schema)(item).pipe(
                Effect.asSome,
                Effect.catchTag('SchemaError', error => {
                    skipped.push(summarizeSchemaIssues(error.issue));

                    return Effect.succeed(Option.none<S['Type']>());
                })
            );

            if (Option.isSome(result)) {
                decoded.push(result.value);
            }
        }

        if (isNotEmptyArray(skipped)) {
            yield* Effect.logWarning(`Monobank: skipped ${String(skipped.length)} malformed ${label}(s): ${skipped.join(' | ')}`);
        }

        return decoded;
    });

    constructor(token: string, retryBaseDelayMs: number) {
        super();
        this.headers = { 'X-Token': token };
        this.retryBaseDelay = retryBaseDelayMs;
    }
}
