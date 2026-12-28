import type { Pbkdf2StateInterface } from '../service/interface/pbkdf2-state.interface';
import type { hmac } from '@noble/hashes/hmac.js';

export const startPbkdf2 = (keyedHash: ReturnType<typeof hmac.create>, salt: Uint8Array): Pbkdf2StateInterface => {
    const firstBlock = keyedHash
        .clone()
        .update(salt)
        .update(Uint8Array.of(0, 0, 0, 1))
        .digest();

    return { completedRounds: 1, chain: firstBlock, accumulator: firstBlock.slice(0, 32) };
};
