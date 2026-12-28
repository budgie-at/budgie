import type { Pbkdf2StateInterface } from '../service/interface/pbkdf2-state.interface';
import type { hmac } from '@noble/hashes/hmac.js';

const NIBBLE_VALUES = 16;
const XOR_OF_NIBBLE_PAIRS = new Uint8Array(NIBBLE_VALUES * NIBBLE_VALUES);

XOR_OF_NIBBLE_PAIRS.forEach((_, pair) => {
    const left = Math.floor(pair / NIBBLE_VALUES);
    const right = pair % NIBBLE_VALUES;

    XOR_OF_NIBBLE_PAIRS[pair] =
        2 * XOR_OF_NIBBLE_PAIRS[Math.floor(left / 2) * NIBBLE_VALUES + Math.floor(right / 2)] + ((left + right) % 2);
});

const xorBytes = (left: number, right: number): number => {
    const leftLow = left % NIBBLE_VALUES;
    const rightLow = right % NIBBLE_VALUES;

    return (
        NIBBLE_VALUES * XOR_OF_NIBBLE_PAIRS[left - leftLow + (right - rightLow) / NIBBLE_VALUES] +
        XOR_OF_NIBBLE_PAIRS[leftLow * NIBBLE_VALUES + rightLow]
    );
};

export const advancePbkdf2 = (
    keyedHash: ReturnType<typeof hmac.create>,
    state: Pbkdf2StateInterface,
    rounds: number
): Pbkdf2StateInterface => {
    const chain = Uint8Array.from(state.chain);
    const accumulator = Uint8Array.from(state.accumulator);

    for (let round = 0; round < rounds; round += 1) {
        keyedHash.clone().update(chain).digestInto(chain);

        for (let index = 0; index < accumulator.length; index += 1) {
            accumulator[index] = xorBytes(accumulator[index], chain[index]);
        }
    }

    return { completedRounds: state.completedRounds + rounds, chain, accumulator };
};
