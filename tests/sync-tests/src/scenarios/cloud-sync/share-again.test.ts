import { BudgetService } from '@budgie/budget';
import { HouseholdShareService } from '@budgie/cloud-sync';
import {
    AccountEntityTable,
    AccountTypeEnum,
    BudgetKindEnum,
    BudgetPeriodEnum,
    CategoryEntityTable,
    Db,
    HOUSEHOLD_SYNC_ZONE,
    PRECISION,
    SyncZoneRoleEnum,
    UserIconNameEnum
} from '@budgie/contracts';
import { AccountService, CategoryService } from '@budgie/ledger';
import { describe, expect } from '@effect/vitest';
import { and, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import {
    expectNoRejections,
    GROCERIES_ID,
    onShareDevice,
    pullHousehold,
    queryRows,
    shareAndUpload,
    shareDevices,
    startHousehold,
    testDb,
    uploadDevice
} from '../../harness';

import type { FakeCloudDeliveryOptionsInterface } from '../../harness/cloud/fake-cloud-delivery-options.interface';
import type { DB } from '@budgie/contracts';

const LIMIT = 50 * PRECISION;
const appLayer = Layer.mergeAll(AccountService.layer, BudgetService.layer, CategoryService.layer);

const deliveries: readonly { readonly name: string; readonly isRenamed: boolean; readonly delivery: FakeCloudDeliveryOptionsInterface }[] =
    [
        { name: 'after a rename', isRenamed: true, delivery: {} },
        { name: 'in a reversed delivery', isRenamed: false, delivery: { order: 'reverse' } },
        { name: 'after a rename, in an earlier batch', isRenamed: true, delivery: { chunkSize: 1 } },
        { name: 'in a reversed delivery, in an earlier batch', isRenamed: false, delivery: { chunkSize: 1, order: 'reverse' } }
    ];

const onOwner = <A, E>(effect: Effect.Effect<A, E, Db | AccountService | BudgetService | CategoryService>) =>
    effect.pipe(Effect.provide(appLayer), Effect.provideService(Db, testDb));

const createWallet = (title: string) =>
    Effect.flatMap(AccountService, service =>
        service.create({ title, type: AccountTypeEnum.CASH, icon: UserIconNameEnum.Wallet, instrumentId: 1, currentBalance: 0 })
    );

const shareBudgetOfGroceries = (name: string) =>
    Effect.gen(function* () {
        const budget = yield* onOwner(
            Effect.flatMap(BudgetService, service =>
                service.createBudget({
                    name,
                    kind: BudgetKindEnum.MAIN,
                    period: BudgetPeriodEnum.MONTHLY,
                    periodStartDay: 1,
                    useLastDayOfMonth: false,
                    overallLimit: 2 * LIMIT,
                    otherLimit: LIMIT,
                    instrumentId: 1,
                    categoryLimits: [{ categoryId: GROCERIES_ID, limitAmount: LIMIT }]
                })
            )
        );

        yield* onShareDevice(
            testDb,
            Effect.flatMap(HouseholdShareService, service => service.shareBudget(budget.id))
        );
    });

const readParentTitle = (database: DB) =>
    queryRows<{ readonly title: string }>(
        database,
        `SELECT p.title FROM accounts c INNER JOIN accounts p ON p.id = c.parent_id WHERE c.title = 'Card' AND c.sync_zone = ?`,
        [HOUSEHOLD_SYNC_ZONE]
    );

const readLimits = (database: DB) =>
    queryRows<{ readonly amount: number }>(
        database,
        `SELECT l.limit_amount AS amount FROM budget_category_limits l INNER JOIN budgets b ON b.id = l.budget_id
        WHERE b.name = 'Second' AND b.sync_zone = ?`,
        [HOUSEHOLD_SYNC_ZONE]
    );

const startSharing = Effect.map(startHousehold(SyncZoneRoleEnum.PARTICIPANT), ({ deviceB: member, clouds }) => {
    const send = (delivery: FakeCloudDeliveryOptionsInterface = {}) =>
        uploadDevice(testDb, clouds).pipe(
            Effect.andThen(pullHousehold(member, clouds, 'member', delivery)),
            Effect.map(expectNoRejections)
        );
    const exchange = (delivery: FakeCloudDeliveryOptionsInterface) =>
        send(delivery).pipe(
            Effect.andThen(uploadDevice(member, clouds)),
            Effect.andThen(pullHousehold(testDb, clouds, 'owner')),
            Effect.map(expectNoRejections)
        );

    return { member, clouds, send, exchange };
});

describe('cloud-sync/sharing a record again after its deletion', () => {
    shareDevices('household devices', it => {
        it.effect.each(deliveries)('keeps the parent of an account that arrives before it $name', ({ isRenamed, delivery }) =>
            Effect.gen(function* () {
                const { member, clouds, send, exchange } = yield* startSharing;
                const parent = yield* onOwner(createWallet('Joint'));

                const card = yield* onOwner(createWallet('Card'));

                yield* testDb.update(AccountEntityTable).set({ parentId: parent.id }).where(eq(AccountEntityTable.id, card.id));
                yield* uploadDevice(testDb, clouds);
                yield* shareAndUpload(testDb, clouds, parent.id);
                yield* send();
                yield* onShareDevice(
                    testDb,
                    Effect.flatMap(HouseholdShareService, service => service.unshareAccount(parent.id))
                );
                yield* send();
                yield* shareAndUpload(testDb, clouds, parent.id);

                if (isRenamed) {
                    yield* testDb.update(AccountEntityTable).set({ title: 'Renamed' }).where(eq(AccountEntityTable.id, parent.id));
                }

                yield* exchange(delivery);

                const expected = [{ title: isRenamed ? 'Renamed' : 'Joint' }];

                expect([yield* readParentTitle(member), yield* readParentTitle(testDb)]).toEqual([expected, expected]);
            })
        );

        it.effect.each(deliveries)('keeps the limit of a budget that arrives before its category $name', ({ isRenamed, delivery }) =>
            Effect.gen(function* () {
                const { member, clouds, send, exchange } = yield* startSharing;
                const isSharedGroceries = and(
                    eq(CategoryEntityTable.syncZone, HOUSEHOLD_SYNC_ZONE),
                    eq(CategoryEntityTable.isDefault, true)
                );

                yield* Effect.flatMap(CategoryService, service => service.deleteById(GROCERIES_ID)).pipe(
                    Effect.provide(CategoryService.layer),
                    Effect.provideService(Db, member)
                );
                yield* shareBudgetOfGroceries('First');
                yield* send();

                const [shared] = yield* testDb.select().from(CategoryEntityTable).where(isSharedGroceries);

                yield* onOwner(Effect.flatMap(CategoryService, service => service.deleteById(shared.id)));
                yield* send();
                yield* shareBudgetOfGroceries('Second');
                yield* uploadDevice(testDb, clouds);

                if (isRenamed) {
                    yield* testDb.update(CategoryEntityTable).set({ title: 'Food' }).where(isSharedGroceries);
                }

                yield* exchange(delivery);

                expect([yield* readLimits(member), yield* readLimits(testDb)]).toEqual([[{ amount: LIMIT }], [{ amount: LIMIT }]]);
            })
        );
    });
});
