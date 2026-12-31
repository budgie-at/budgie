import { CloudSyncInstallId, SyncOwnRecordService, SyncSwitchService, syncAccountBalanceRefresherLayer } from '@budgie/cloud-sync';
import { SyncRecordTypeEnum } from '@budgie/contracts';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

const paymentType: string = SyncRecordTypeEnum.TRANSACTION;
const cloudLayer = Layer.mergeAll(SyncOwnRecordService.layer, SyncSwitchService.layer).pipe(
    Layer.provide([syncAccountBalanceRefresherLayer, Layer.succeed(CloudSyncInstallId, Effect.succeed('phone'))])
);

export const takeZoneWithoutPayments = Effect.gen(function* () {
    const ownRecordService = yield* SyncOwnRecordService;
    const switchService = yield* SyncSwitchService;

    yield* ownRecordService.absorb();

    const records = yield* ownRecordService.findUploads(1000);

    yield* switchService.replaceWithZone(records.filter(({ recordType }) => recordType !== paymentType));
}).pipe(Effect.provide(cloudLayer));
