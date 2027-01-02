import { vi } from 'bun:test';
import { createSign, createVerify, generateKeyPairSync } from 'node:crypto';

import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import { jsbn, pki, random } from 'node-forge';

import { EnableBankingSetupErrorReasonEnum } from '../src/sync/enum/enable-banking-setup-error-reason.enum';
import { parseEnableBankingApplicationId } from '../src/sync/utils/parse-enable-banking-application-id.util';
import { parseEnableBankingPem } from '../src/sync/utils/parse-enable-banking-pem.util';
import { resolveEnableBankingCallbackUrl } from '../src/sync/utils/resolve-enable-banking-callback-url.util';
import { signRs256 } from '../src/sync/utils/sign-rs256.util';

const APPLICATION_ID = '8b1d8f2e-2a7c-4f43-9d4e-3c8f6a1b9e55';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pkcs8Pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
const pkcs1Pem = privateKey.export({ type: 'pkcs1', format: 'pem' });
const encryptedPem = privateKey.export({ type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase: 'secret' });

const observeLibrarySigning = (pem: string) => {
    const forgeKey = pki.privateKeyFromPem(pem);
    const parseKey = vi.spyOn(pki, 'privateKeyFromPem').mockReturnValueOnce(forgeKey);

    return { parseKey, librarySign: vi.spyOn(forgeKey, 'sign') };
};

const restoreMocks = Effect.sync(() => void vi.restoreAllMocks());

it('reads the application id from a key file name', () => {
    expect(parseEnableBankingApplicationId(`${APPLICATION_ID}.pem`)).toBe(APPLICATION_ID);
    expect(parseEnableBankingApplicationId(`${APPLICATION_ID}.pem.txt`)).toBe(APPLICATION_ID);
    expect(parseEnableBankingApplicationId(`${APPLICATION_ID}.txt`)).toBeNull();
    expect(parseEnableBankingApplicationId(` ${APPLICATION_ID} `)).toBe(APPLICATION_ID);
    expect(parseEnableBankingApplicationId('private.key')).toBeNull();
    expect(parseEnableBankingApplicationId(`${APPLICATION_ID} (1).pem`)).toBeNull();
});

it.effect('accepts PKCS#8 and PKCS#1 keys and signs RS256 like node crypto', () =>
    Effect.gen(function* () {
        const signingInput = 'eyJhbGciOiJSUzI1NiJ9.eyJpc3MiOiJlbmFibGViYW5raW5nLmNvbSJ9';

        for (const pem of [pkcs8Pem, pkcs1Pem]) {
            const normalizedPem = yield* parseEnableBankingPem(pem);
            const signature = yield* signRs256(normalizedPem, signingInput);

            expect(createVerify('RSA-SHA256').update(signingInput).verify(publicKey, Buffer.from(signature, 'base64url'))).toBe(true);
            expect(signature).toMatch(/^[\w-]+$/u);
        }

        const repeatedSignature = yield* signRs256(yield* parseEnableBankingPem(pkcs8Pem), `${signingInput}.second`);

        expect(
            createVerify('RSA-SHA256').update(`${signingInput}.second`).verify(publicKey, Buffer.from(repeatedSignature, 'base64url'))
        ).toBe(true);
    })
);

it.effect('gives the same signature as node crypto for 2048, 3072 and 4096 bit keys without library signing', () =>
    Effect.gen(function* () {
        for (const modulusLength of [2048, 3072, 4096]) {
            const key = generateKeyPairSync('rsa', { modulusLength }).privateKey;
            const expected = createSign('RSA-SHA256').update('header.payload-ü').sign(key, 'base64url');
            const pem = yield* parseEnableBankingPem(key.export({ type: 'pkcs8', format: 'pem' }));
            expect((yield* parseEnableBankingPem(key.export({ type: 'pkcs1', format: 'pem' }))) === pem).toBe(true);
            const { parseKey, librarySign } = observeLibrarySigning(pem);

            expect(yield* signRs256(pem, 'header.payload-ü')).toBe(expected);
            expect(yield* signRs256(pem, 'header.payload-ü')).toBe(expected);
            expect(parseKey.mock.calls.length).toBe(1);
            expect(parseKey.mock.calls[0]?.[0] === pem).toBe(true);
            expect(librarySign).not.toHaveBeenCalled();

            yield* restoreMocks;
        }
    }).pipe(Effect.ensuring(restoreMocks))
);

it.effect('requests fresh random bytes for every signature and delegates to node-forge when they are unusable', () =>
    Effect.gen(function* () {
        const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
        const expected = createSign('RSA-SHA256').update('header.payload').sign(key, 'base64url');
        const pem = yield* parseEnableBankingPem(key.export({ type: 'pkcs1', format: 'pem' }));
        const { librarySign } = observeLibrarySigning(pem);
        const getRandomBytes = vi.spyOn(random, 'getBytesSync');

        expect(yield* signRs256(pem, 'header.payload')).toBe(expected);
        expect(getRandomBytes.mock.calls).toEqual([[256]]);
        expect(yield* signRs256(pem, 'header.payload')).toBe(expected);
        expect(getRandomBytes.mock.calls).toEqual([[256], [256]]);
        expect(librarySign).not.toHaveBeenCalled();

        getRandomBytes.mockReturnValueOnce('\0'.repeat(256));
        expect(yield* signRs256(pem, 'header.payload')).toBe(expected);
        expect(librarySign).toHaveBeenCalledTimes(1);
    }).pipe(Effect.ensuring(restoreMocks))
);

it.effect('leaves a key with a broken CRT value to the node-forge signing', () =>
    Effect.gen(function* () {
        const forgeKey = pki.privateKeyFromPem(privateKey.export({ type: 'pkcs1', format: 'pem' }));
        const brokenPem = pki.privateKeyToPem({ ...forgeKey, qInv: forgeKey.qInv.add(jsbn.BigInteger.ONE) });
        const { librarySign } = observeLibrarySigning(brokenPem);

        yield* signRs256(brokenPem, 'header.payload');
        yield* signRs256(brokenPem, 'header.payload');

        expect(librarySign).toHaveBeenCalledTimes(2);
    }).pipe(Effect.ensuring(restoreMocks))
);

it.effect('rejects a key too small for the padding', () =>
    Effect.gen(function* () {
        const { ONE } = jsbn.BigInteger;
        const smallPem = pki.privateKeyToPem(pki.setRsaPrivateKey(ONE, ONE, ONE, ONE, ONE, ONE, ONE, ONE));

        expect((yield* Effect.flip(signRs256(smallPem, 'header.payload'))).reason).toBe(EnableBankingSetupErrorReasonEnum.INVALID_FORMAT);
    })
);

it.effect('evicts cached RSA keys cleanly beyond the cache limit', () =>
    Effect.gen(function* () {
        const signingInput = 'eyJhbGciOiJSUzI1NiJ9.eyJpc3MiOiJlbmFibGViYW5raW5nLmNvbSJ9';

        for (let index = 0; index < 10; index += 1) {
            const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
            const pem = yield* parseEnableBankingPem(pair.privateKey.export({ type: 'pkcs8', format: 'pem' }));
            const signature = yield* signRs256(pem, `${signingInput}.${index}`);

            expect(
                createVerify('RSA-SHA256').update(`${signingInput}.${index}`).verify(pair.publicKey, Buffer.from(signature, 'base64url'))
            ).toBe(true);
        }
    })
);

it.effect('rejects encrypted and malformed keys with a clear reason', () =>
    Effect.gen(function* () {
        const encrypted = yield* Effect.flip(parseEnableBankingPem(encryptedPem));
        const malformed = yield* Effect.flip(parseEnableBankingPem('not a key'));

        expect(encrypted.reason).toBe(EnableBankingSetupErrorReasonEnum.ENCRYPTED);
        expect(malformed.reason).toBe(EnableBankingSetupErrorReasonEnum.INVALID_FORMAT);
    })
);

it('only treats the exact callback address as the Enable Banking callback', () => {
    expect(resolveEnableBankingCallbackUrl('budgie://enable-banking/callback?code=a&state=b')).toBe(
        'budgie://enable-banking/callback?code=a&state=b'
    );
    expect(resolveEnableBankingCallbackUrl('/enable-banking/callback?code=a&state=b')).toBe(
        'budgie://enable-banking/callback?code=a&state=b'
    );
    expect(resolveEnableBankingCallbackUrl('budgie://other?x=enable-banking/callback')).toBeNull();
    expect(resolveEnableBankingCallbackUrl('/account/1')).toBeNull();
});
