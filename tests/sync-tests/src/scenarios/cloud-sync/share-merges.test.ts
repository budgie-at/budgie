import { TestSeedService } from '@budgie-at/test-kit';
import { ExternalSourceEnum, HOUSEHOLD_SYNC_ZONE, SyncZoneRoleEnum } from '@budgie/contracts';
import { describe, expect } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { expectLedgers, pullHousehold, shareAndUpload, shareDevices, startHousehold, testDb, uploadDevice } from '../../harness';
import { AMOUNT, editsOf, nestInNewMerge, readsOf } from '../../harness/cloud/merge-edits';

type Phone = ReturnType<typeof editsOf> & ReturnType<typeof readsOf>;

const OUTSIDE_HOUSEHOLD = `transactions WHERE sync_zone <> '${HOUSEHOLD_SYNC_ZONE}'`;

const mergePair = (phone: Phone) =>
    Effect.gen(function* () {
        yield* phone.bank('tx-expense', { mcc: '4829' });
        yield* phone.bank('tx-income', { mcc: '4829', seconds: 5 });
        yield* phone.consolidate;
    });

const mergeNested = (phone: Phone) =>
    Effect.gen(function* () {
        yield* mergePair(phone);
        yield* phone.bank('tx-income-2', { mcc: '4829', seconds: 10 });

        const [incomeId] = yield* phone.column<number>(`SELECT id AS value FROM transactions WHERE external_id = 'tx-income-2'`);

        yield* phone.seed.updateTransaction(incomeId, { externalSource: ExternalSourceEnum.CSV });
        yield* nestInNewMerge(phone);
    });

const rows = [
    {
        name: 'a pair',
        merge: mergePair,
        links: ['tx-expense > TRANSFER_PAIR', 'tx-income > TRANSFER_PAIR'],
        separated: { balances: [-AMOUNT, AMOUNT], links: [], merges: [] }
    },
    {
        name: 'a pair inside another pair',
        merge: mergeNested,
        links: [
            'EXPENSE tx-expense > TRANSFER_PAIR',
            'tx-expense > TRANSFER_PAIR',
            'tx-income > TRANSFER_PAIR',
            'tx-income-2 > TRANSFER_PAIR'
        ],
        separated: {
            balances: [-AMOUNT, 2 * AMOUNT],
            links: ['tx-expense > TRANSFER_PAIR', 'tx-income > TRANSFER_PAIR'],
            merges: ['TRANSFER_PAIR']
        }
    }
].flatMap(row => [true, false].map(isUploadedBefore => ({ ...row, isUploadedBefore })));

describe('cloud-sync/sharing accounts of a merge', () => {
    shareDevices('merges', it => {
        it.effect.each(rows)(
            'gives a member $name made before the share (uploaded before: $isUploadedBefore)',
            ({ merge, links, separated, isUploadedBefore }) =>
                Effect.gen(function* () {
                    const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.PARTICIPANT);
                    const phone = { ...editsOf(testDb), ...readsOf(testDb) };
                    const member = readsOf(deviceB);
                    const settled = { pending: 0, outbox: [], hollow: 0, entriesOfDeleted: 0 };
                    const expectShared = (expected: Parameters<typeof member.expectState>[0]) =>
                        Effect.gen(function* () {
                            yield* phone.expectState({ ...expected, ...settled });
                            expect(yield* member.state).toEqual(yield* phone.state);
                            yield* phone.expectCount(OUTSIDE_HOUSEHOLD, 0);
                            yield* member.expectCount(OUTSIDE_HOUSEHOLD, 0);
                            yield* expectLedgers(testDb, deviceB);
                        });

                    yield* new TestSeedService(testDb).accountPair();
                    yield* merge(phone);
                    yield* isUploadedBefore ? uploadDevice(testDb, clouds) : Effect.void;
                    yield* shareAndUpload(testDb, clouds, yield* phone.accountId());
                    yield* shareAndUpload(testDb, clouds, yield* phone.accountId('mono-to'));
                    yield* pullHousehold(deviceB, clouds, 'member');
                    yield* expectShared({ balances: [-AMOUNT, AMOUNT], links, merges: ['TRANSFER_PAIR'] });

                    yield* phone.undo;
                    yield* uploadDevice(testDb, clouds);
                    yield* pullHousehold(deviceB, clouds, 'member');
                    yield* expectShared(separated);
                })
        );
    });
});
