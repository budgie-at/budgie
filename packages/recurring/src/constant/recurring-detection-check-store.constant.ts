import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';

import type { RecurringDetectionCheckStoreInterface } from '../interface/recurring-detection-check-store.interface';

export const RecurringDetectionCheckStore = Context.Reference<RecurringDetectionCheckStoreInterface>(
    '@budgie/recurring/RecurringDetectionCheckStore',
    { defaultValue: () => ({ read: Effect.succeed(null), save: () => Effect.void }) }
);
