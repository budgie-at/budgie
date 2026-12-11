import { isDefined } from '@rnw-community/shared';

const embeddingJsonCache = new WeakMap<Uint8Array, string>();

export const convertEmbeddingToJson = (embedding: Uint8Array): string => {
    const cached = embeddingJsonCache.get(embedding);

    if (isDefined(cached)) {
        return cached;
    }

    const serialized = JSON.stringify([...new Float32Array(embedding.buffer, embedding.byteOffset, embedding.byteLength / 4)]);

    embeddingJsonCache.set(embedding, serialized);

    return serialized;
};
