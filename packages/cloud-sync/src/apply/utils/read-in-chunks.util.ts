import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';

import { isEmptyArray } from '@rnw-community/shared';

import { SYNC_CHUNK_SIZE } from '../constant/sync-chunk-size.constant';

import type { Db, DbError } from '@budgie/contracts';

export const readInChunks = Effect.fnUntraced(function* <T, I extends number | string = string>(
    items: readonly I[],
    runChunk: (chunk: readonly I[], placeholders: string) => Effect.Effect<readonly T[], DbError, Db>
) {
    if (isEmptyArray(items)) {
        return [];
    }

    const chunks = yield* Effect.forEach(Arr.chunksOf(items, SYNC_CHUNK_SIZE), chunk => runChunk(chunk, chunk.map(() => '?').join(', ')));

    return chunks.flat();
});
