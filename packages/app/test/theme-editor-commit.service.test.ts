import { DEFAULT_SETTINGS, SettingsRepository, ThemeModeEnum, ThemePresetEnum, UiThemeService } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Ref from 'effect/Ref';

import { ThemeEditorCommitService } from '../src/theme/service/theme-editor-commit.service';

import { inertDbLayer } from './fixture/inert-db-layer';

import type { ThemeSelectionType } from '@budgie/contracts';

const COPY_ID = 7;
const unused = Effect.die('unused');

const dependenciesLayer = (customThemeId: Ref.Ref<number | null>, calls: Ref.Ref<readonly ThemeSelectionType[]>) =>
    Layer.mergeAll(
        Layer.succeed(SettingsRepository, {
            getSettings: () =>
                Effect.map(Ref.get(customThemeId), activeCustomThemeId => ({
                    ...DEFAULT_SETTINGS,
                    activeThemeKey: ThemePresetEnum.DEFAULT_SYSTEM,
                    activeCustomThemeId
                })),
            update: () => unused,
            find: unused,
            findDefaultInstrument: unused,
            findDefaultAccount: unused,
            findSettings: unused
        }),
        Layer.succeed(UiThemeService, {
            select: () => unused,
            updatePalette: (selection: ThemeSelectionType) =>
                Effect.gen(function* () {
                    yield* Ref.update(calls, previous => [...previous, selection]);
                    yield* Effect.yieldNow;
                    yield* Ref.set(customThemeId, COPY_ID);

                    return COPY_ID;
                }),
            createRandom: () => unused,
            resetToBase: () => unused,
            rename: () => unused,
            duplicate: () => unused,
            delete: () => unused,
            restore: () => unused
        })
    );

describe('ThemeEditorCommitService', () => {
    it.effect('serializes commits so the second edit targets the copy the first one created', () =>
        Effect.gen(function* () {
            const customThemeId = yield* Ref.make<number | null>(null);
            const calls = yield* Ref.make<readonly ThemeSelectionType[]>([]);
            const layer = Layer.effect(ThemeEditorCommitService, ThemeEditorCommitService.make).pipe(
                Layer.provide(dependenciesLayer(customThemeId, calls))
            );
            const service = yield* Effect.provide(ThemeEditorCommitService, layer);

            yield* Effect.all(
                [
                    service.commit({ scales: { radius: 1.5 } }, ThemeModeEnum.LIGHT),
                    service.commit({ scales: { text: 1.1 } }, ThemeModeEnum.LIGHT)
                ],
                { concurrency: 'unbounded' }
            );

            expect(yield* Ref.get(calls)).toEqual([{ presetKey: ThemePresetEnum.DEFAULT_SYSTEM }, { customThemeId: COPY_ID }]);
        }).pipe(Effect.provide(inertDbLayer))
    );
});
