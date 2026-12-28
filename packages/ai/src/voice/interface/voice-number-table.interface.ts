export interface VoiceNumberTableInterface {
    readonly numbers: ReadonlyMap<string, number>;
    readonly multipliers: ReadonlyMap<string, number>;
    readonly thousands: ReadonlySet<string>;
    readonly connectors: ReadonlySet<string>;
    readonly vocabulary: ReadonlySet<string>;
}
