import type * as Effect from 'effect/Effect';

export interface FakeCloudDeliveryOptionsInterface {
    readonly order?: 'upload' | 'reverse' | 'shuffled';
    readonly chunkSize?: number;
    readonly isDuplicated?: boolean;
    readonly accountId?: string;
    readonly afterBatch?: Effect.Effect<unknown, unknown>;
}
