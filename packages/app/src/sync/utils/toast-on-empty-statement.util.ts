import { SyncStatementEmptyError } from '@budgie/sync';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { showErrorToast } from '../../@generic/utils/show-error-toast/show-error-toast';

export const toastOnEmptyStatement =
    (title: string, message: string) =>
    <A, E, R>(effect: Effect.Effect<A, E, R>) =>
        Effect.catchIf(effect, Schema.is(SyncStatementEmptyError), () => Effect.sync(() => void showErrorToast(title, message)));
