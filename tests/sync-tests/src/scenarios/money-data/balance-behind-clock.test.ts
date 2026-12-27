import { AccountBalanceRepository, AccountTypeEnum, PRECISION } from '@budgie/contracts';
import { AccountBalanceIncrementalService } from '@budgie/ledger';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { VoiceReviewBatchCreateService } from '../../../../../packages/app/src/ai/service/voice-review-batch-create.service';
import { seed, testDb, TestLayer } from '../../harness';

const DAY_SECONDS = 86_400;
const OPERATED_AT = new Date('2026-06-02T12:00:00.000Z');

const stampEntriesAhead = (accountId: number) =>
    testDb.$client.unsafe('UPDATE transaction_entries SET created_at = unixepoch() + ? WHERE account_id = ?', [DAY_SECONDS, accountId]);

describe('balances recalculated while the clock is behind the entries', () => {
    it.effect.each(['first', 'repeated'])('counts every entry once on the %s recalculation', recalculation =>
        Effect.gen(function* () {
            const balances = yield* AccountBalanceRepository;
            const { updateBalancesByAccountIds } = yield* AccountBalanceIncrementalService;
            const category = yield* seed.category('Coffee');
            const account = yield* seed.account({ type: AccountTypeEnum.CASH });
            const addExpense = (units: number) =>
                seed.manualExpense({ accountId: account.id, amount: units * PRECISION, operatedAt: OPERATED_AT });
            const expectBalance = Effect.fnUntraced(function* (units: number) {
                const [resolved] = yield* balances.getByAccountId(account.id);
                const [netWorth] = yield* balances.getNetWorth(account.instrumentId);

                expect(resolved.balance).toBe(units * PRECISION);
                expect(netWorth.netWorth).toBe(units * PRECISION);
            });

            if (recalculation === 'repeated') {
                yield* updateBalancesByAccountIds([account.id]);
            }

            yield* addExpense(30);
            yield* stampEntriesAhead(account.id);
            yield* updateBalancesByAccountIds([account.id]);
            yield* expectBalance(-30);

            yield* addExpense(12);
            yield* updateBalancesByAccountIds([account.id]);
            yield* expectBalance(-42);

            yield* (yield* VoiceReviewBatchCreateService).create(
                [{ id: 'voice', amount: 5, currency: null, description: 'Coffee', accountId: account.id, categoryId: category.id }],
                account.id
            );
            yield* expectBalance(-47);
        }).pipe(Effect.provide(Layer.provideMerge(VoiceReviewBatchCreateService.layer, TestLayer)))
    );
});
