import { vi } from 'bun:test';

import { CommentEmbeddingRepository, MerchantEmbeddingRepository, TransactionEmbeddingRepository } from '@budgie/categorization';
import { CategoryRepository, DbError, TagRepository } from '@budgie/contracts';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Atom from 'effect/reactivity/Atom';

import { emptyFn } from '@rnw-community/shared';

import { appAtomRegistry } from '../src/@generic/constant/app-atom-registry.constant';
import { translationDrainerSnapshotAtom } from '../src/ai/constant/ai-snapshot-atoms.constant';
import { AiRebuildResultEnum } from '../src/ai/enum/ai-rebuild-result.enum';
import { AiEmbeddingStatusService } from '../src/ai/service/ai-embedding-status.service';
import { AiTranslationStatusService } from '../src/ai/service/ai-translation-status.service';
import { EmbeddingDrainerService } from '../src/ai/service/embedding-drainer.service';
import { TranslationDrainerService } from '../src/ai/service/translation-drainer.service';
import { EmbeddingProgressStore } from '../src/ai/store/embedding-progress.store';
import { ProgressStore } from '../src/ai/store/progress.store';
import { TranslationProgressStore } from '../src/ai/store/translation-progress.store';

import { inertDbLayer } from './fixture/inert-db-layer';

vi.mock('@op-engineering/op-sqlite', () => ({}));
vi.mock('../src/ai/service/embedding-drainer.service', async () => {
    const { tagModule } = await import('./fixture/mock-modules');

    return { EmbeddingDrainerService: tagModule('EmbeddingDrainer') };
});
vi.mock('../src/ai/service/translation-drainer.service', async () => {
    const { tagModule } = await import('./fixture/mock-modules');

    return { TranslationDrainerService: tagModule('TranslationDrainer') };
});
vi.mock('expo-constants', () => import('./fixture/expo-constants-module'));

for (const subsystem of ['learning', 'translation']) {
    for (const unknown of [false, true]) {
        it.effect(`${subsystem} leaves a deferred rebuild intact on re-entry with unknown count ${unknown}`, () =>
            Effect.gen(function* () {
                let pending = 1;
                let resets = 0;
                let failReset = false;
                let complete = false;
                let resumes = 0;
                let unavailable = unknown;
                const progress = new ProgressStore(
                    Atom.keepAlive(Atom.make({ percent: 100, pending: 0, total: 8 })),
                    Effect.suspend(() =>
                        unavailable ? Effect.fail(DbError.make({ cause: new Error('busy') })) : Effect.succeed([8, pending] as const)
                    ),
                    0
                );
                const reset = Effect.gen(function* () {
                    if (failReset) {
                        return yield* DbError.make({ cause: new Error('reset failed') });
                    }
                    resets += 1;
                    pending = 8;
                });
                const drainer = {
                    pause: () => Effect.void,
                    resume: () =>
                        Effect.sync(() => {
                            resumes += 1;
                        }),
                    boost: () =>
                        Effect.gen(function* () {
                            if (complete) {
                                pending = 0;
                            }
                            yield* progress.refresh();
                        })
                };
                const make =
                    subsystem === 'learning'
                        ? AiEmbeddingStatusService.make.pipe(
                              Effect.provide([
                                  Layer.mock(MerchantEmbeddingRepository)({ truncate: reset }),
                                  Layer.mock(CommentEmbeddingRepository)({ truncate: Effect.void }),
                                  Layer.mock(TransactionEmbeddingRepository)({
                                      markAllForEmbedding: Effect.void,
                                      clearNonIndexableFlags: Effect.void
                                  }),
                                  Layer.mock(EmbeddingDrainerService)({ ...drainer, drainers: [] }),
                                  Layer.succeed(EmbeddingProgressStore, progress)
                              ])
                          )
                        : AiTranslationStatusService.make.pipe(
                              Effect.provide([
                                  Layer.mock(CategoryRepository)({ resetAllTranslations: reset }),
                                  Layer.mock(TagRepository)({ resetAllTranslations: Effect.void }),
                                  Layer.mock(TranslationDrainerService)({
                                      ...drainer,
                                      snapshot: translationDrainerSnapshotAtom,
                                      cancelBoost: emptyFn
                                  }),
                                  Layer.succeed(TranslationProgressStore, progress)
                              ])
                          );
                const first = yield* (yield* make).rebuild();
                expect(appAtomRegistry.get(progress.snapshot)).toMatchObject({ isRebuilding: true, percent: 0 });
                pending = 3;
                const second = yield* (yield* make).rebuild();
                expect({ first, second, pending, resets }).toEqual({
                    first: AiRebuildResultEnum.DEFERRED,
                    second: AiRebuildResultEnum.DEFERRED,
                    pending: 3,
                    resets: 1
                });
                unavailable = false;
                pending = 0;
                yield* progress.refresh();
                expect(appAtomRegistry.get(progress.snapshot).pending).toBe(0);
                failReset = true;
                expect(yield* Effect.isFailure((yield* make).rebuild())).toBe(true);
                expect(resumes).toBe(2);
                failReset = false;
                complete = true;
                expect(yield* (yield* make).rebuild()).toBe(AiRebuildResultEnum.COMPLETED);
                expect(resets).toBe(2);
                expect(resumes).toBe(3);
            }).pipe(Effect.scoped, Effect.provide(inertDbLayer))
        );
    }
}
