import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { EnableBankingSetupErrorReasonEnum } from '../enum/enable-banking-setup-error-reason.enum';
import { EnableBankingSetupError } from '../error/enable-banking-setup.error';

import type { pki } from 'node-forge';

const MAX_CACHED_KEYS = 8;
const MIN_MODULUS_BYTES = 62;
const BIGINT_ONE = 1n;
const SHA256_DIGEST_INFO_PREFIX = '3031300d060960864801650304020105000420';
const parsedKeyCache = new Map<string, pki.rsa.PrivateKey>();

const getPrivateKey = (forgePki: typeof pki, privateKeyPem: string): pki.rsa.PrivateKey => {
    const cached = parsedKeyCache.get(privateKeyPem);

    if (isDefined(cached)) {
        parsedKeyCache.delete(privateKeyPem);
        parsedKeyCache.set(privateKeyPem, cached);

        return cached;
    }

    const parsed = forgePki.privateKeyFromPem(privateKeyPem);

    if (parsedKeyCache.size >= MAX_CACHED_KEYS) {
        const oldestKey = parsedKeyCache.keys().next().value;

        if (isDefined(oldestKey)) {
            parsedKeyCache.delete(oldestKey);
        }
    }

    parsedKeyCache.set(privateKeyPem, parsed);

    return parsed;
};

const toBigInt = (value: pki.rsa.PrivateKey['n']) => BigInt(`0x${value.toString(16)}`);

const modPow = (base: bigint, exponent: bigint, modulus: bigint) =>
    Array.from(exponent.toString(2)).reduce((result, bit) => {
        const squared = (result * result) % modulus;

        return bit === '1' ? (squared * base) % modulus : squared;
    }, BIGINT_ONE);

const signDigest = (key: pki.rsa.PrivateKey, digestHex: string): string | null => {
    const [modulus, firstPrime, secondPrime] = [toBigInt(key.n), toBigInt(key.p), toBigInt(key.q)];
    const byteLength = Math.ceil(key.n.bitLength() / 8);

    if (byteLength < MIN_MODULUS_BYTES || firstPrime * secondPrime !== modulus) {
        return null;
    }

    const message = BigInt(`0x01${`00${SHA256_DIGEST_INFO_PREFIX}${digestHex}`.padStart((byteLength - 2) * 2, 'f')}`);
    const first = modPow(message % firstPrime, toBigInt(key.dP), firstPrime);
    const second = modPow(message % secondPrime, toBigInt(key.dQ), secondPrime);
    const difference = ((first - second) % firstPrime) + firstPrime;
    const signature = second + ((difference * toBigInt(key.qInv)) % firstPrime) * secondPrime;

    return modPow(signature, toBigInt(key.e), modulus) === message ? signature.toString(16).padStart(byteLength * 2, '0') : null;
};

export const signRs256 = (privateKeyPem: string, signingInput: string) =>
    Effect.promise(() => import('node-forge')).pipe(
        Effect.flatMap(({ md, pki: forgePki, util }) =>
            Effect.try({
                try: () => {
                    const key = getPrivateKey(forgePki, privateKeyPem);
                    const digest = md.sha256.create().update(signingInput, 'utf8');
                    const signature = signDigest(key, digest.digest().toHex());

                    return util
                        .encode64(isDefined(signature) ? util.hexToBytes(signature) : key.sign(digest))
                        .replaceAll('+', '-')
                        .replaceAll('/', '_')
                        .replaceAll('=', '');
                },
                catch: () => EnableBankingSetupError.make({ reason: EnableBankingSetupErrorReasonEnum.INVALID_FORMAT })
            })
        )
    );
