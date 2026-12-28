import { RecurringDetectionCheckStore } from '@budgie/recurring';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { makeLazyStorage } from '../../@generic/utils/make-lazy-storage.util';

export const recurringDetectionCheckStoreLayer = Layer.effect(
    RecurringDetectionCheckStore,
    Effect.gen(function* () {
        const storageKey = '@budgie:recurring-detection-check';
        const getStorage = yield* makeLazyStorage('recurring-detection-check.sqlite');

        return {
            read: Effect.promise(async () => (await getStorage().getItem(storageKey)) ?? null),
            save: (check: string) => Effect.promise(async () => getStorage().setItem(storageKey, check))
        };
    })
);
