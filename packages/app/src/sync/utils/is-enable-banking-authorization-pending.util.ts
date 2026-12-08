import { EnableBankingPendingAuthorizationSchema } from '@budgie/sync';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';
import * as SecureStore from 'expo-secure-store';

import { isNotEmptyString } from '@rnw-community/shared';

import { PIN_SECURE_STORE_OPTIONS } from '../../auth/constant/pin-secure-store-options.constant';
import { ENABLE_BANKING_PENDING_KEY } from '../constant/enable-banking-pending-key.constant';

const decodePending = Schema.decodeUnknownOption(Schema.fromJsonString(EnableBankingPendingAuthorizationSchema));

export const isEnableBankingAuthorizationPending = (): boolean => {
    const stored = SecureStore.getItem(ENABLE_BANKING_PENDING_KEY, PIN_SECURE_STORE_OPTIONS);

    return isNotEmptyString(stored) && Option.exists(decodePending(stored), pending => pending.expiresAtMs > Date.now());
};
