import { PRECISION, SyncErrorCodeEnum, SyncStatusEnum } from '@budgie/contracts';
import { EnableBankingSyncService } from '@budgie/sync';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    buildEnableBankingToken,
    buildEnableBankingTransaction,
    enableBankingStub,
    fetchAccountBalance,
    fetchEnableBankingTransactions,
    fetchSyncById,
    freezeDateClock,
    makeEnableBankingSyncStale,
    seedEnableBankingAccount,
    TestLayer
} from '../../harness';

const UID = 'uid-bank-error';
const HASH = 'hash-bank-error';
const SESSION = 'session-bank-error';

const seedWithRefusedBalance = Effect.fnUntraced(function* (error: { readonly status: number; readonly error: string }) {
    enableBankingStub.session(SESSION, [{ uid: UID, hash: HASH }]);
    enableBankingStub.balancesError(UID, error);

    return yield* seedEnableBankingAccount({ hash: HASH, token: buildEnableBankingToken(SESSION) });
});

describe('enable-banking/bank-error', () => {
    it.effect.each([
        { status: 400, error: 'ASPSP_ERROR', lastErrorCode: SyncErrorCodeEnum.BANK_UNAVAILABLE, reason: '(ASPSP_ERROR)' },
        { status: 408, error: 'ASPSP_TIMEOUT', lastErrorCode: SyncErrorCodeEnum.BANK_UNAVAILABLE, reason: '(ASPSP_TIMEOUT)' },
        {
            status: 400,
            error: 'ASPSP_ACCOUNT_NOT_ACCESSIBLE',
            lastErrorCode: SyncErrorCodeEnum.ACCOUNT_NOT_LINKED,
            reason: '(ASPSP_ACCOUNT_NOT_ACCESSIBLE)'
        },
        { status: 422, error: 'WRONG_REQUEST_PARAMETERS', lastErrorCode: null, reason: '(WRONG_REQUEST_PARAMETERS)' },
        { status: 400, error: 'Free text from the bank', lastErrorCode: null, reason: '(400)' }
    ])('explains $error and recovers by itself once the bank answers', ({ status, error, lastErrorCode, reason }) =>
        Effect.gen(function* () {
            const service = yield* EnableBankingSyncService;
            const { sync } = yield* seedWithRefusedBalance({ status, error });
            enableBankingStub.transactions(UID, () => ({ status, error }));

            yield* service.sync();

            const failed = yield* fetchSyncById(sync.id);
            expect(failed).toMatchObject({ enabled: true, status: SyncStatusEnum.FAILED, lastErrorCode });
            expect(failed.lastError).toContain(reason);
            expect(failed.forwardSyncFromAt).toEqual(sync.forwardSyncFromAt);

            enableBankingStub.balances(UID);
            enableBankingStub.transactions(UID, () => ({ transactions: [buildEnableBankingTransaction()] }));
            yield* service.sync();

            expect(yield* fetchSyncById(sync.id)).toMatchObject({ status: SyncStatusEnum.IDLE, lastError: null, lastErrorCode: null });
            expect(yield* fetchEnableBankingTransactions()).toHaveLength(1);
        }).pipe(Effect.provide(TestLayer))
    );

    freezeDateClock(new Date('2026-11-04T10:00:00.000Z'));

    it.effect('still imports transactions while the bank refuses the balance, and reconciles once it answers', () =>
        Effect.gen(function* () {
            const service = yield* EnableBankingSyncService;
            const { account, sync } = yield* seedWithRefusedBalance({ status: 400, error: 'ASPSP_ERROR' });
            enableBankingStub.transactions(UID, () => ({ transactions: [buildEnableBankingTransaction({ booking_date: '2026-11-04' })] }));

            yield* service.sync();

            expect(yield* fetchEnableBankingTransactions()).toHaveLength(1);
            expect(yield* fetchSyncById(sync.id)).toMatchObject({ status: SyncStatusEnum.IDLE, lastError: null, reconciledAt: null });

            enableBankingStub.balances(UID, '100.00', 'ITBD', '2026-11-04T03:00:00.000Z');
            yield* makeEnableBankingSyncStale(sync.id);
            yield* service.sync();

            expect(yield* fetchEnableBankingTransactions()).toHaveLength(1);
            expect((yield* fetchSyncById(sync.id)).reconciledAt).not.toBeNull();
            expect(yield* fetchAccountBalance(account.id)).toBe(100 * PRECISION);
        }).pipe(Effect.provide(TestLayer))
    );
});
