import { isDefined } from '@rnw-community/shared';

interface FakeSecureStoreOptions {
    readonly keychainService?: string;
}

const toEntryName = (key: string, options?: FakeSecureStoreOptions) =>
    isDefined(options?.keychainService) ? `${options.keychainService}:${key}` : key;

export const secrets = new Map<string, string>();

export const failures = { get: '', set: '', delete: '' };

export const AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY = 0;

const failWhen = (failingName: string, name: string) =>
    failingName === name ? Promise.reject(new Error('The keychain is not available')) : Promise.resolve();

export const getItemAsync = (key: string, options?: FakeSecureStoreOptions) =>
    failWhen(failures.get, toEntryName(key, options)).then(() => secrets.get(toEntryName(key, options)) ?? null);

export const setItemAsync = (key: string, value: string, options?: FakeSecureStoreOptions) =>
    failWhen(failures.set, toEntryName(key, options)).then(() => void secrets.set(toEntryName(key, options), value));

export const deleteItemAsync = (key: string, options?: FakeSecureStoreOptions) =>
    failWhen(failures.delete, toEntryName(key, options)).then(() => void secrets.delete(toEntryName(key, options)));

export const resetSecureStore = () => {
    secrets.clear();
    Object.assign(failures, { get: '', set: '', delete: '' });
};
