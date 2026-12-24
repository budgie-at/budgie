import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { EnableBankingSetupErrorReasonEnum } from '../enum/enable-banking-setup-error-reason.enum';
import { EnableBankingSetupError } from '../error/enable-banking-setup.error';

import type { pki } from 'node-forge';

const MAX_CACHED_KEYS = 8;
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

export const signRs256 = (privateKeyPem: string, signingInput: string) =>
    Effect.promise(() => import('node-forge')).pipe(
        Effect.flatMap(({ md, pki: forgePki, util }) =>
            Effect.try({
                try: () =>
                    util
                        .encode64(getPrivateKey(forgePki, privateKeyPem).sign(md.sha256.create().update(signingInput, 'utf8')))
                        .replaceAll('+', '-')
                        .replaceAll('/', '_')
                        .replaceAll('=', ''),
                catch: () => EnableBankingSetupError.make({ reason: EnableBankingSetupErrorReasonEnum.INVALID_FORMAT })
            })
        )
    );
