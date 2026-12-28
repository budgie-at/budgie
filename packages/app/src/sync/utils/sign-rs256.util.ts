import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { EnableBankingSetupErrorReasonEnum } from '../enum/enable-banking-setup-error-reason.enum';
import { EnableBankingSetupError } from '../error/enable-banking-setup.error';

import type { pki } from 'node-forge';

const MAX_CACHED_KEYS = 8;
const MIN_MODULUS_BYTES = 62;
const BIGINT_ZERO = 0n;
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

const modInverse = (value: bigint, modulus: bigint) => {
    let [remainder, nextRemainder, coefficient, nextCoefficient] = [modulus, value, BIGINT_ZERO, BIGINT_ONE];

    while (nextRemainder > BIGINT_ZERO) {
        const quotient = remainder / nextRemainder;

        [remainder, nextRemainder] = [nextRemainder, remainder - quotient * nextRemainder];
        [coefficient, nextCoefficient] = [nextCoefficient, coefficient - quotient * nextCoefficient];
    }

    return coefficient < BIGINT_ZERO ? coefficient + modulus : coefficient;
};

const signDigest = (key: pki.rsa.PrivateKey, digestHex: string, getRandomHex: (byteLength: number) => string): string | null => {
    const [modulus, firstPrime, secondPrime] = [toBigInt(key.n), toBigInt(key.p), toBigInt(key.q)];
    const byteLength = Math.ceil(key.n.bitLength() / 8);

    if (byteLength < MIN_MODULUS_BYTES || firstPrime * secondPrime !== modulus) {
        return null;
    }

    const message = BigInt(`0x01${`00${SHA256_DIGEST_INFO_PREFIX}${digestHex}`.padStart((byteLength - 2) * 2, 'f')}`);
    const publicExponent = toBigInt(key.e);
    const blindingFactor = BigInt(`0x${getRandomHex(byteLength)}`) % modulus;
    const blindedMessage = (message * modPow(blindingFactor, publicExponent, modulus)) % modulus;
    const first = modPow(blindedMessage % firstPrime, toBigInt(key.dP), firstPrime);
    const second = modPow(blindedMessage % secondPrime, toBigInt(key.dQ), secondPrime);
    const difference = ((first - second) % firstPrime) + firstPrime;
    const blindedSignature = second + ((difference * toBigInt(key.qInv)) % firstPrime) * secondPrime;
    const signature = (blindedSignature * modInverse(blindingFactor, modulus)) % modulus;

    return modPow(signature, publicExponent, modulus) === message ? signature.toString(16).padStart(byteLength * 2, '0') : null;
};

export const signRs256 = (privateKeyPem: string, signingInput: string) =>
    Effect.promise(() => import('node-forge')).pipe(
        Effect.flatMap(({ md, pki: forgePki, random, util }) =>
            Effect.try({
                try: () => {
                    const key = getPrivateKey(forgePki, privateKeyPem);
                    const digest = md.sha256.create().update(signingInput, 'utf8');
                    const signature = signDigest(key, digest.digest().toHex(), byteLength =>
                        util.bytesToHex(random.getBytesSync(byteLength))
                    );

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
