import { useAtomRefresh, useAtomValue } from '@effect/atom-react/Hooks';
import * as Cause from 'effect/Cause';
import * as AsyncResult from 'effect/reactivity/AsyncResult';

import { getErrorMessage } from '@rnw-community/shared';

import { appAtomRuntime } from '../../@generic/runtime/app.runtime';
import { withSyncRepairService } from '../utils/with-sync-repair-service.util';

const syncDuplicateRepairPreviewAtom = appAtomRuntime.atom(
    withSyncRepairService(syncRepairService => syncRepairService.previewDuplicates())
);

export const useSyncDuplicateRepairPreviewQuery = () => {
    const result = useAtomValue(syncDuplicateRepairPreviewAtom);
    const refresh = useAtomRefresh(syncDuplicateRepairPreviewAtom);
    const preview = AsyncResult.isSuccess(result) ? result.value : null;
    const errorMessage = AsyncResult.isFailure(result) ? result.cause.pipe(Cause.squash, getErrorMessage) : null;

    return { errorMessage, isLoading: result.waiting, preview, refresh };
};
