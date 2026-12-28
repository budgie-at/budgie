import { pbkdf2Sync } from 'node:crypto';

export const RAW_KEY_ENTRY = 'database_raw_key:database_raw_key';

export const readFakeSalt = (contents: string) => Buffer.from(contents).subarray(0, 16);

export const deriveRawKeyWithNode = (pin: string, salt: Uint8Array) => pbkdf2Sync(pin, salt, 256_000, 32, 'sha512').toString('hex');

export const opensFakeDatabase = (contents: string | undefined, key: string | null) => {
    const pin = contents?.split('@').at(1) ?? null;

    if (key === pin || contents === undefined || pin === null || key?.startsWith("x'") !== true) {
        return key === pin;
    }

    const salt = readFakeSalt(contents);

    return key === `x'${deriveRawKeyWithNode(pin, salt)}${salt.toString('hex')}'`;
};
