import { assertStoredBalancesMatchLedger, makeTestDbLayer, resetTestDb } from '@budgie-at/test-kit';
import { ExternalSourceEnum } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    AMOUNT,
    bootstrapDevices,
    DELIVERIES,
    expectOutboxesEmpty,
    OPERATED_AT,
    pullDevice,
    pullWithAutomation,
    pushDevice,
    queryRows,
    readBalances,
    reapplyAll,
    refreshAndSettle,
    revertCanonicalMergeOf,
    testDb
} from '../../harness';

import type { DB } from '@budgie/contracts';

const SECOND_OFFSET_MS = 7_200_000;
const CAPTURE_OFFSET_MS = 60_000;

const twoCaptures = bootstrapDevices(seed =>
    Effect.gen(function* () {
        yield* seed.accountPair();
        const [{ id: accountId }] = yield* queryRows<{ readonly id: number }>(
            testDb,
            `SELECT id FROM accounts WHERE external_id = 'mono-from'`
        );

        for (const index of [0, 1]) {
            const operatedAt = new Date(OPERATED_AT.getTime() + index * SECOND_OFFSET_MS);

            yield* seed.bankPairExpense({ externalId: `bank-${index}`, operatedAt }, { accountId, amount: AMOUNT });
            yield* seed.manualExpense({
                accountId,
                amount: AMOUNT,
                operatedAt: new Date(operatedAt.getTime() + CAPTURE_OFFSET_MS),
                title: 'Coffee Shop',
                externalSource: ExternalSourceEnum.APPLE_PAY_AUTOMATION
            });
        }
    })
);

const readEntries = (database: DB) =>
    queryRows<{ readonly entries: number; readonly hollow: number }>(
        database,
        `SELECT COUNT(*) AS entries,
            (SELECT COUNT(*) FROM transactions t WHERE t.deleted_at IS NULL AND t.consolidation_type IS NULL
                AND t.consolidation_parent_transaction_id IS NULL
                AND NOT EXISTS (SELECT 1 FROM transaction_entries e WHERE e.transaction_id = t.id)) AS hollow
        FROM transaction_entries`
    );

describe('cloud-sync/concurrent merge entries of another original', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('returned by the peer', it => {
        it.effect.each(DELIVERIES)('keeps every capture entry after crosswise undos, B pulling %o', delivery =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* twoCaptures;

                yield* reapplyAll(testDb);
                yield* reapplyAll(deviceB);
                yield* revertCanonicalMergeOf(testDb, 'bank-0');
                yield* revertCanonicalMergeOf(testDb, 'bank-1');
                yield* reapplyAll(testDb);
                yield* pullWithAutomation(testDb, cloud, 'device-a');
                yield* pushDevice(testDb, cloud);
                yield* revertCanonicalMergeOf(deviceB, 'bank-1');
                yield* revertCanonicalMergeOf(testDb, 'bank-1');
                yield* pushDevice(testDb, cloud);
                yield* pullDevice(deviceB, cloud, 'device-b', delivery);
                yield* pushDevice(deviceB, cloud);
                yield* pullWithAutomation(testDb, cloud, 'device-a', { chunkSize: 1, order: 'reverse' });

                expect(yield* readEntries(testDb)).toEqual([{ entries: 4, hollow: 0 }]);
                yield* assertStoredBalancesMatchLedger(testDb);

                yield* refreshAndSettle(deviceB, cloud);

                expect(yield* readEntries(testDb)).toEqual([{ entries: 4, hollow: 0 }]);
                expect(yield* readEntries(deviceB)).toEqual([{ entries: 4, hollow: 0 }]);
                expect(yield* readBalances(deviceB)).toEqual(yield* readBalances(testDb));
                yield* expectOutboxesEmpty(deviceB);
                yield* assertStoredBalancesMatchLedger(deviceB);

                const balances = yield* readBalances(testDb);

                yield* resetTestDb(deviceB);
                yield* pullDevice(deviceB, cloud, 'device-c');

                expect(yield* readEntries(deviceB)).toEqual([{ entries: 4, hollow: 0 }]);
                expect(yield* readBalances(deviceB)).toEqual(balances);
            })
        );
    });
});
