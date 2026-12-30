import { BudgetRepository, computeSpent } from '@budgie/budget';
import { AccountBalanceRepository, PRECISION } from '@budgie/contracts';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { OPERATED_AT } from '../../harness/cloud/cloud-fixtures';
import { makeFamilyZone, openOwnDevices, openOwnFamily, settleOwnDevices } from '../../harness/cloud/own-devices';

import type { OwnDevice } from '../../harness/cloud/own-devices';

const ADD_BUDGET = `INSERT INTO budgets (name, period, period_start_day, use_last_day_of_month, overall_limit, other_limit, instrument_id, sync_id, sync_zone)
    VALUES ('Home', 'MONTHLY', 1, 0, 100, 10, 1, 'budget', 'personal')`;

const spentOn = (device: OwnDevice) =>
    Effect.gen(function* () {
        const [budgetId] = yield* device.column<number>(`SELECT id AS value FROM budgets WHERE sync_id = 'budget'`);
        const repository = yield* BudgetRepository;
        const entries = yield* repository.findBudgetSpentEntries(OPERATED_AT, new Date(OPERATED_AT.getTime() + 1000), 1, budgetId);

        return computeSpent(entries, 1).spentOverall / PRECISION;
    }).pipe(Effect.provide(BudgetRepository.layer), device.provide);

const cardsOn = (device: OwnDevice) =>
    Effect.flatMap(AccountBalanceRepository, repository => repository.getHomeAccountRows(1)).pipe(
        Effect.map(rows => rows.filter(({ account }) => account.externalId === 'mono-from').map(({ account }) => account.syncZone)),
        Effect.provide(AccountBalanceRepository.layer),
        device.provide
    );

it.effect('a shared budget counts what is shared, a joint bank account once, the same on every phone', () =>
    Effect.gen(function* () {
        const devices = yield* openOwnDevices(['a1', 'b1', 'c1']);
        const [phone, partner] = devices;
        const family = makeFamilyZone('a');
        const shareOf = (device: OwnDevice, externalId: string, isShared = true) =>
            Effect.flatMap(
                device.column<string>(
                    `SELECT sync_id AS value FROM accounts WHERE external_id = '${externalId}' AND sync_zone = 'personal'`
                ),
                ([syncId]) => device.share(syncId, isShared)
            );
        const expectSpent = Effect.fnUntraced(function* (expected: number) {
            expect(yield* settleOwnDevices(devices)).toBeLessThan(5);
            expect(yield* Effect.forEach(devices, spentOn)).toEqual([expected, expected, expected]);
        });

        yield* Effect.forEach(devices, device => device.join(family));

        for (const [device, amount] of [
            [phone, 5],
            [partner, 3]
        ] as const) {
            yield* device.seed.accountPair();
            yield* device.run(`UPDATE accounts SET external_source = 'MONOBANK'`);
            yield* device.bank('tx-expense');
            yield* device.seed.manualExpense({
                accountId: yield* device.accountId('mono-to'),
                amount: amount * PRECISION,
                operatedAt: OPERATED_AT,
                title: 'Private'
            });
            yield* device.refreshBalances;
        }

        yield* phone.run(ADD_BUDGET);
        expect(yield* spentOn(phone)).toBe(15);
        yield* phone.share('budget');
        yield* shareOf(phone, 'mono-from');
        yield* expectSpent(10);
        yield* shareOf(partner, 'mono-from');
        yield* expectSpent(10);
        expect(yield* Effect.forEach(devices, cardsOn)).toEqual([['personal'], ['personal'], ['a']]);
        yield* shareOf(partner, 'mono-to');
        yield* expectSpent(13);
        yield* shareOf(phone, 'mono-to');
        yield* expectSpent(15);
        yield* shareOf(phone, 'mono-to', false);
        yield* shareOf(phone, 'mono-from', false);
        yield* expectSpent(13);
        yield* phone.share('budget', false);
        yield* settleOwnDevices(devices);
        expect(yield* spentOn(phone)).toBe(15);
        yield* partner.expectCount('budgets', 0);
    })
);

it.effect('a refund to a private account leaves a shared budget the same on every phone', () =>
    Effect.gen(function* () {
        const { phone, tablet, partner, shared, hidden, settle } = yield* openOwnFamily;
        const spent = Effect.andThen(settle, Effect.forEach([phone, tablet, partner], spentOn));

        yield* phone.run(ADD_BUDGET);
        yield* phone.mergeRefund('tx-expense', 'tx-income');
        expect(yield* spentOn(phone)).toBe(0);
        yield* phone.share('budget');
        yield* phone.share(shared);
        expect(yield* spent).toEqual([10, 10, 10]);
        yield* phone.share(hidden);
        expect(yield* spent).toEqual([0, 0, 0]);
    })
);

it.effect('a shared budget no longer counts an archived account, on every phone', () =>
    Effect.gen(function* () {
        const { phone, tablet, partner, shared, settle } = yield* openOwnFamily;
        const spent = Effect.andThen(settle, Effect.forEach([phone, tablet, partner], spentOn));

        yield* phone.run(ADD_BUDGET);
        yield* phone.share('budget');
        yield* phone.share(shared);
        expect(yield* spent).toEqual([10, 10, 10]);
        yield* phone.run(`UPDATE accounts SET deleted_at = 5 WHERE sync_id = '${shared}'`);
        expect(yield* spent).toEqual([0, 0, 0]);
    })
);
