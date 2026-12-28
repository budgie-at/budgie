import * as Effect from 'effect/Effect';
import * as SecureStore from 'expo-secure-store';

import { isNotEmptyString } from '@rnw-community/shared';

import { PIN_KEY } from '../../../auth/constant/pin-key.constant';
import { PIN_SECURE_STORE_OPTIONS } from '../../../auth/constant/pin-secure-store-options.constant';
import { RAW_DATABASE_KEY, RAW_DATABASE_KEY_OPTIONS } from '../constant/raw-database-key.constant';

export const persistDatabaseKey = (key: string | null) =>
    Effect.promise(() => SecureStore.deleteItemAsync(RAW_DATABASE_KEY, RAW_DATABASE_KEY_OPTIONS)).pipe(
        Effect.ignoreCause,
        Effect.andThen(
            Effect.promise(() =>
                isNotEmptyString(key)
                    ? SecureStore.setItemAsync(PIN_KEY, key, PIN_SECURE_STORE_OPTIONS)
                    : SecureStore.deleteItemAsync(PIN_KEY, PIN_SECURE_STORE_OPTIONS)
            )
        )
    );
