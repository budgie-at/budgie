import { PIN_SECURE_STORE_OPTIONS } from '../../../auth/constant/pin-secure-store-options.constant';

import type { SecureStoreOptions } from 'expo-secure-store';

export const RAW_DATABASE_KEY = 'database_raw_key';

export const RAW_DATABASE_KEY_OPTIONS: SecureStoreOptions = { ...PIN_SECURE_STORE_OPTIONS, keychainService: RAW_DATABASE_KEY };
