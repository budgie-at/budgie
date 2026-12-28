export interface Pbkdf2StateInterface {
    readonly completedRounds: number;
    readonly chain: Uint8Array;
    readonly accumulator: Uint8Array;
}
