import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Scope from 'effect/Scope';

import type { ReceiptScanService } from '../service/receipt-scan.service';
import type { Db } from '@budgie/contracts';
import type { SyncFileReader } from '@budgie/sync';

const receiptScanMemoMap = Layer.makeMemoMapUnsafe();
const receiptScanScope = Scope.makeUnsafe();

export const withReceiptScanService = <A, E>(use: (service: ReceiptScanService['Service']) => Effect.Effect<A, E, Db | SyncFileReader>) =>
    Effect.gen(function* () {
        const { ReceiptScanService: Service } = yield* Effect.promise(() => import('../service/receipt-scan.service'));
        const serviceContext = yield* Layer.buildWithMemoMap(Service.layer, receiptScanMemoMap, receiptScanScope);

        return yield* use(Context.get(serviceContext, Service));
    });
