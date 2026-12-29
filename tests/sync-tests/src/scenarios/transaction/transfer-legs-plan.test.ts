import { makeTestDatabase } from '@budgie-at/test-kit';
import { Db, ExternalSourceEnum, TransactionRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { TestLayer, testDb } from '../../harness';

const REFRESHED_STATISTICS = [
    ['transaction_entries', 'transaction_entries_account_base_instrument_idx', '106990 1251 1251 1 1 1'],
    ['transaction_entries', 'transaction_entries_account_idx', '108992 1251'],
    ['transaction_entries', 'transaction_entries_live_account_amount_transaction_idx', '106990 1251 2 1'],
    ['transaction_entries', 'transaction_entries_live_account_created_idx', '107991 1251 834'],
    ['transaction_entries', 'transaction_entries_live_transaction_account_amount_idx', '106990 1 1 1'],
    ['transactions', 'transactions_external_idx', '69288 1251 1'],
    ['transactions', 'transactions_pattern_match_idx', '98999 1251 417 2'],
    ['transactions', 'transactions_to_account_idx', '15995 1251'],
    ['transactions', 'transactions_visible_external_source_type_operated_idx', '69288 1251 1251 1']
];

describe('transaction/transfer-legs-plan', () => {
    it.effect('keeps the transfer lookup on the source and type index with refreshed statistics', () =>
        Effect.gen(function* () {
            const statements: { readonly sql: string; readonly params: ReadonlyArray<unknown> | undefined }[] = [];
            const database = yield* makeTestDatabase(testDb.$client, (sql, params) => statements.push({ sql, params }));

            yield* testDb.$client.unsafe('DELETE FROM sqlite_stat1');
            yield* Effect.forEach(
                REFRESHED_STATISTICS,
                row => testDb.$client.unsafe('INSERT INTO sqlite_stat1 (tbl, idx, stat) VALUES (?, ?, ?)', row),
                { discard: true }
            );
            yield* testDb.$client.unsafe('ANALYZE sqlite_schema');
            yield* Effect.flatMap(TransactionRepository, repository =>
                repository.findUnconsolidatedTransferLegs(1, ExternalSourceEnum.PRIVATBANK)
            ).pipe(Effect.provideService(Db, database));

            const [lookup] = statements;
            const plan = yield* testDb.$client.unsafe<{ readonly detail: string }>(`EXPLAIN QUERY PLAN ${lookup.sql}`, lookup.params);

            expect(plan.map(({ detail }) => detail).join('\n')).toContain('transactions_visible_external_source_type_operated_idx');
        }).pipe(Effect.provide(TestLayer))
    );
});
