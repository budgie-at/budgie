import { PRECISION } from '@budgie/contracts';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { settleOwnDevices } from './own-devices';

import type { FamilyZone, OwnDevice } from './own-devices';

export interface OwnAccountInterface {
    readonly id: number;
    readonly syncId: string;
}

export interface OwnPaymentInterface {
    readonly id: number;
    readonly syncId: string;
    readonly type: string;
    readonly mergeType: string | null;
    readonly externalId: string | null;
    readonly comment: string | null;
    readonly accountId: number;
    readonly amount: number;
    readonly lines: number;
}

export type OwnSay = (...what: readonly unknown[]) => void;

export interface OwnProgramInterface {
    readonly random: () => number;
    readonly pick: <T>(list: readonly T[]) => T;
    readonly say: OwnSay;
    readonly flag: (name: string, ...what: readonly unknown[]) => void;
    readonly problems: string[];
    readonly devices: OwnDevice[];
    readonly zones: ReadonlyMap<string, OwnDevice['zone']>;
    readonly hasMatcher: boolean;
    readonly notes: Map<string, string[]>;
    readonly payments: Map<string, boolean>;
    readonly replaced: Map<string, string>;
    readonly dirty: Set<string>;
    readonly dropped: Set<string>;
    readonly everShared: Set<string>;
    family: FamilyZone | null;
    isLate: boolean;
    created: number;
}

export const makeOwnRandom = (seed: number) => {
    let state = 1 + ((seed * 7919) % 2_147_483_646);
    const random = () => {
        state = (state * 48_271) % 2_147_483_647;

        return (state - 1) / 2_147_483_646;
    };

    random();
    random();
    random();

    return random;
};

export const createOwnPayment = Effect.fnUntraced(function* (
    program: OwnProgramInterface,
    device: OwnDevice,
    accountId: number,
    amount: number,
    seconds: number,
    income: boolean
) {
    program.created += 1;

    const name = `${income ? 'income' : 'expense'}-${device.person}-${program.created}`;
    const input = { externalId: name, operatedAt: new Date(Date.UTC(2026, 9, 2, 10) + seconds * 1000) };
    const line = { accountId, amount: amount * PRECISION, mccCategoryId: null };

    yield* income ? device.seed.bankPairIncome(input, line) : device.seed.bankPairExpense(input, line);
    yield* device.refreshBalances;
    program.payments.set(name, true);

    return name;
});

export const connectOwnDevice = (program: OwnProgramInterface, device: OwnDevice) => {
    const { family } = program;

    return device.setFamily(isDefined(family) && family.people.has(device.person) ? family : null);
};

export const settleOwnProgram = (program: OwnProgramInterface) =>
    Effect.andThen(
        Effect.forEach(program.devices, device => connectOwnDevice(program, device)),
        settleOwnDevices(program.devices, program.hasMatcher)
    );

export const checkStoredBalances = (program: OwnProgramInterface, device: OwnDevice) =>
    device.matchesLedger.pipe(
        Effect.catchCause(cause =>
            Effect.sync(() => {
                program.flag('stored balances are wrong', Cause.pretty(cause).slice(0, 300));
            })
        )
    );
