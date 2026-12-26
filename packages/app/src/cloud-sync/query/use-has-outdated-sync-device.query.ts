import { SyncDeviceService } from '@budgie/cloud-sync';
import { SyncRecordEntityTable } from '@budgie/contracts';
import * as Effect from 'effect/Effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { databaseQueryAtom } from '../../@generic/utils/database-query-atom.util';

const hasOutdatedSyncDeviceAtom = databaseQueryAtom(
    [SyncRecordEntityTable],
    Effect.flatMap(SyncDeviceService, syncDeviceService => syncDeviceService.hasOutdatedDevice())
);

export const useHasOutdatedSyncDeviceQuery = (): boolean => AsyncResult.getOrElse(useLiveAtomValue(hasOutdatedSyncDeviceAtom), () => false);
