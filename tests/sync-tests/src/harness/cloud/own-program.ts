import * as Effect from 'effect/Effect';
import * as TestClock from 'effect/testing/TestClock';

import { isDefined } from '@rnw-community/shared';

import { makeFamilyZone, openOwnDevices } from './own-devices';
import { OWN_ACTIONS } from './own-program-actions';
import { checkOwnProgram } from './own-program-checks';
import { checkStoredBalances, connectOwnDevice, createOwnPayment, makeOwnRandom, settleOwnProgram } from './own-program-state';
import { watchOwnFamily } from './own-program-watch';
import { queryRows } from './share-harness';

import type { OwnAccountInterface, OwnPaymentInterface, OwnProgramInterface, OwnSay } from './own-program-state';

const CALM =
    'fetch fetch fetch part publish publish publish half late share unshare text receipt category amount amount split move delete create create create transfer convert match match match refund double undo dropAccount replace replace replace replace replace leave remove end join join glimpse glimpse full full lose archive archive label label tag tag limit limit rule rule debt debt attach attach attach'.split(
        ' '
    );
const STRESS =
    'fetch part part publish half half glimpse glimpse late share share unshare unshare move text receipt receipt match match match refund double undo undo leave remove join join full lose dropAccount replace replace replace replace replace split archive archive archive label tag limit limit rule debt debt attach attach'.split(
        ' '
    );

const OWN_PAYMENTS = `SELECT t.id, t.sync_id AS syncId, t.type, t.consolidation_type AS mergeType, t.external_id AS externalId, t.comment, MIN(e.account_id) AS accountId,
        SUM(e.amount) AS amount, COUNT(*) AS lines
    FROM transactions t INNER JOIN transaction_entries e ON e.transaction_id = t.id AND e.original_transaction_id IS NULL AND e.deleted_at IS NULL
    WHERE t.sync_zone = 'personal' AND t.deleted_at IS NULL AND t.consolidation_parent_transaction_id IS NULL
    GROUP BY t.id ORDER BY t.sync_id`;

const ACCOUNTS = `SELECT id, sync_id AS syncId FROM accounts WHERE sync_zone = 'personal' AND deleted_at IS NULL ORDER BY sync_id`;

const installOwnGlobals = Effect.fnUntraced(function* (random: () => number) {
    const original = { random: Math.random, now: Date.now };
    let now = Date.UTC(2026, 9, 1);

    Math.random = random;
    Date.now = () => (now += 1);
    yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
            Math.random = original.random;
            Date.now = original.now;
        })
    );
});

const openOwnProgram = Effect.fnUntraced(function* (random: () => number, say: OwnSay) {
    const problems: string[] = [];
    const devices = [...(yield* openOwnDevices(['a1', 'a2', 'b1', 'b2', 'c1']))];
    const program: OwnProgramInterface = {
        random,
        pick: <T>(list: readonly T[]) => list[Math.floor(random() * list.length)],
        say,
        flag: (name, ...what) => {
            say('!!!', name, ...what);
            problems.push(name);
        },
        problems,
        devices,
        zones: new Map(devices.map(({ person, zone }) => [person, zone])),
        hasMatcher: random() < 0.5,
        notes: new Map<string, string[]>(),
        payments: new Map<string, boolean>(),
        replaced: new Map<string, string>(),
        dirty: new Set<string>(),
        dropped: new Set<string>(),
        everShared: new Set<string>(),
        family: null,
        isLate: false,
        created: 0
    };

    return program;
});

const seedFamily = Effect.fnUntraced(function* (program: OwnProgramInterface) {
    const { devices, random } = program;
    const family = makeFamilyZone('a');

    program.family = family;
    watchOwnFamily(program, family);

    for (const [index, count] of [
        [0, 3],
        [2, 2],
        [4, 1]
    ] as const) {
        const device = devices[index];

        yield* device.join(family);

        for (let account = 0; account < count; account += 1) {
            const { syncId } = yield* device.seed.account({
                title: `${device.person}-${account + 1}`,
                externalId: `${device.person}-${account + 1}`
            });

            yield* device.run('UPDATE accounts SET title_search = lower(title)');

            if (random() < 0.6 && isDefined(syncId)) {
                program.everShared.add(syncId);
                yield* device.share(syncId);
            }
        }
    }
});

const seedPayments = Effect.fnUntraced(function* (program: OwnProgramInterface) {
    const { devices } = program;

    for (const amount of [10, 20]) {
        for (const index of [0, 2]) {
            const accounts = yield* queryRows<{ readonly id: number }>(devices[index].database, 'SELECT id FROM accounts ORDER BY id');

            for (let at = 0; at + 1 < accounts.length; at += 1) {
                yield* createOwnPayment(program, devices[index], accounts[at].id, amount, at * 90_000 + amount * 4000, false);
                yield* createOwnPayment(program, devices[index], accounts[at + 1].id, amount, at * 90_000 + amount * 4000 + 5, true);
            }
        }
    }
});

const playStep = Effect.fnUntraced(function* (program: OwnProgramInterface, step: number, actions: readonly string[]) {
    const { random, pick } = program;
    const device = pick(program.devices);
    const action = pick(actions);

    yield* TestClock.adjust(1000);
    yield* connectOwnDevice(program, device);

    const accounts = yield* queryRows<OwnAccountInterface>(device.database, ACCOUNTS);
    const shown = yield* queryRows<OwnPaymentInterface>(device.database, OWN_PAYMENTS);
    const payment = shown.at(Math.floor(random() * shown.length));
    const account = accounts.at(Math.floor(random() * accounts.length));
    const did = yield* OWN_ACTIONS[action]({ program, device, step, accounts, account, shown, payment });

    program.say(step, device.name, action, did);
    yield* checkStoredBalances(program, device);
});

export const runOwnProgram = (seed: number, isStress: boolean, say: OwnSay) =>
    Effect.gen(function* () {
        const random = makeOwnRandom(seed);

        yield* installOwnGlobals(random);

        const program = yield* openOwnProgram(random, say);

        yield* seedFamily(program);
        yield* seedPayments(program);

        if (random() < 0.8) {
            yield* settleOwnProgram(program);
        }

        const length = 4 + Math.floor(random() * 25);

        for (let step = 0; step < length; step += 1) {
            yield* playStep(program, step, isStress ? STRESS : CALM);
        }

        yield* checkOwnProgram(program);

        return [...new Set(program.problems)];
    });
