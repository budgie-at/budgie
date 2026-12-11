import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Scope from 'effect/Scope';
import * as Semaphore from 'effect/Semaphore';

import { isDefined } from '@rnw-community/shared';

import type { ReceiptScanService } from '../service/receipt-scan.service';
import type { Db } from '@budgie/contracts';
import type { SyncFileReader } from '@budgie/sync';

const receiptScanScope = Scope.makeUnsafe();
const receiptScanLock = Semaphore.makeUnsafe(1);
let cachedReceiptScanService: ReceiptScanService['Service'] | null = null;

const loadReceiptScanService = receiptScanLock.withPermit(
    Effect.gen(function* () {
        if (isDefined(cachedReceiptScanService)) {
            return cachedReceiptScanService;
        }

        const { ReceiptScanService: Service } = yield* Effect.promise(() => import('../service/receipt-scan.service'));
        const serviceContext = yield* Layer.buildWithScope(Service.layer, receiptScanScope);
        const resolved = Context.get(serviceContext, Service);
        cachedReceiptScanService = resolved;

        return resolved;
    })
);

export const withReceiptScanService = <A, E>(use: (service: ReceiptScanService['Service']) => Effect.Effect<A, E, Db | SyncFileReader>) =>
    Effect.flatMap(loadReceiptScanService, use);
