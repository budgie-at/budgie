import {
    ColorRoleEnum,
    contrastRatio,
    parseColor,
    relativeLuminance,
    SettingsRepository,
    ThemeModeEnum,
    ThemePresetEnum,
    UiThemeRepository,
    UiThemeService
} from '@budgie/contracts';
import { expect, layer } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined } from '@rnw-community/shared';

import { FinanceChatEventEnum } from '../src/engine/enum/finance-chat-event.enum';
import { DescribeThemeTool } from '../src/tool/service/describe-theme-tool.service';
import { FinanceChatSystemMode } from '../src/tool/service/finance-chat-system-mode.service';
import { FinanceThemeReader } from '../src/tool/service/finance-theme-reader.service';
import { UpdateThemeTool } from '../src/tool/service/update-theme-tool.service';

import { makeScriptedModel, makeToolCallingRespond, runAsk } from './harness/finance-chat-harness';
import { TestDbLayer } from './test-context';

import type { FinanceToolResultInterface } from '../src/engine/interface/finance-tool-result.interface';

const systemModeLayer = Layer.succeed(FinanceChatSystemMode, Effect.succeed(ThemeModeEnum.LIGHT));

const toolsLayer = Layer.mergeAll(
    UpdateThemeTool.layer,
    DescribeThemeTool.layer,
    FinanceThemeReader.layer,
    UiThemeService.layer,
    SettingsRepository.layer,
    UiThemeRepository.layer
).pipe(Layer.provide(systemModeLayer));

const takeUndo = (result: FinanceToolResultInterface) =>
    isDefined(result.themeUndo) ? Effect.succeed(result.themeUndo) : Effect.die('The tool result carries no themeUndo');

const readSettings = Effect.flatMap(SettingsRepository, repository => repository.getSettings());

const runFromSystemTheme = Effect.fnUntraced(function* (args: Readonly<Record<string, string>>) {
    const update = yield* UpdateThemeTool;
    const service = yield* UiThemeService;

    yield* service.select({ presetKey: ThemePresetEnum.DEFAULT_SYSTEM });

    return yield* takeUndo(yield* update.run(args));
});

layer(TestDbLayer)('theme tools', it => {
    it.effect('applies an accent to DEFAULT_SYSTEM as a new custom copy and undoes it completely', () =>
        Effect.gen(function* () {
            const update = yield* UpdateThemeTool;
            const reader = yield* FinanceThemeReader;
            const service = yield* UiThemeService;
            const settingsRepository = yield* SettingsRepository;
            const themeRepository = yield* UiThemeRepository;

            yield* service.select({ presetKey: ThemePresetEnum.DEFAULT_SYSTEM });

            const result = yield* update.run({ accent: 'teal' });
            const undo = yield* takeUndo(result);
            const applied = yield* settingsRepository.getSettings();
            const { active } = yield* reader.read();

            expect(undo.previousSelection).toEqual({ presetKey: ThemePresetEnum.DEFAULT_SYSTEM });
            expect(undo.createdCustomThemeIds).toEqual([applied.activeCustomThemeId]);
            expect(applied.activeCustomThemeId).not.toBeNull();
            expect(active.palette.roles[ColorRoleEnum.ACCENT]).toEqual(parseColor('teal'));
            expect(result.summary).toContainEqual({ key: 'applied', value: 'accent' });
            expect(result.note).toBeNull();

            expect(yield* service.restore(undo)).toBe(true);

            const restored = yield* settingsRepository.getSettings();

            expect(restored.activeThemeKey).toBe(ThemePresetEnum.DEFAULT_SYSTEM);
            expect(restored.activeCustomThemeId).toBeNull();
            expect((yield* themeRepository.findById(undo.createdCustomThemeIds[0] ?? 0)) ?? null).toBeNull();
        }).pipe(Effect.provide(toolsLayer))
    );

    it.effect('edits a custom theme in place and undo restores the previous palette exactly', () =>
        Effect.gen(function* () {
            const update = yield* UpdateThemeTool;
            const reader = yield* FinanceThemeReader;
            const service = yield* UiThemeService;

            yield* service.select({ presetKey: ThemePresetEnum.DEFAULT_SYSTEM });
            yield* update.run({ accent: '#ff0000' });

            const before = (yield* reader.read()).active;
            const second = yield* update.run({ radius: 'ROUND' });
            const undo = yield* takeUndo(second);
            const after = (yield* reader.read()).active;

            expect(undo.createdCustomThemeIds).toEqual([]);
            expect(undo.previousSelection).toEqual(before.selection);
            expect(after.palette.scales.radius).toBe(1.6);
            expect(after.selection).toEqual(before.selection);

            expect(yield* service.restore(undo)).toBe(true);

            const restored = (yield* reader.read()).active;

            expect(restored.palette).toEqual(before.palette);
            expect(restored.palette.scales.radius).toBe(1);
        }).pipe(Effect.provide(toolsLayer))
    );

    it.effect('selects a preset without creating a copy and undoes it', () =>
        Effect.gen(function* () {
            const service = yield* UiThemeService;
            const undo = yield* runFromSystemTheme({ preset: 'MIDNIGHT' });
            const applied = yield* readSettings;

            expect(applied.activeThemeKey).toBe(ThemePresetEnum.MIDNIGHT);
            expect(applied.activeCustomThemeId).toBeNull();
            expect(undo.createdCustomThemeIds).toEqual([]);
            expect(yield* service.restore(undo)).toBe(true);
            expect((yield* readSettings).activeThemeKey).toBe(ThemePresetEnum.DEFAULT_SYSTEM);
        }).pipe(Effect.provide(toolsLayer))
    );

    it.effect('undoes two theme calls in one answer, removing every created copy', () =>
        Effect.gen(function* () {
            const update = yield* UpdateThemeTool;
            const service = yield* UiThemeService;
            const themeRepository = yield* UiThemeRepository;
            const first = yield* runFromSystemTheme({ accent: 'teal' });

            yield* service.select({ presetKey: ThemePresetEnum.DEFAULT_LIGHT });

            const second = yield* takeUndo(yield* update.run({ accent: 'red' }));
            const merged = {
                ...first,
                createdCustomThemeIds: [...first.createdCustomThemeIds, ...second.createdCustomThemeIds],
                appliedSelection: second.appliedSelection,
                appliedPalette: second.appliedPalette
            };

            expect(merged.createdCustomThemeIds).toHaveLength(2);
            expect(yield* service.restore(merged)).toBe(true);

            const restored = yield* readSettings;

            expect(restored.activeThemeKey).toBe(ThemePresetEnum.DEFAULT_SYSTEM);
            expect(restored.activeCustomThemeId).toBeNull();

            for (const createdId of merged.createdCustomThemeIds) {
                expect((yield* themeRepository.findById(createdId)) ?? null).toBeNull();
            }
        }).pipe(Effect.provide(toolsLayer))
    );

    it.effect('does nothing when the theme was edited by hand after the tool ran', () =>
        Effect.gen(function* () {
            const service = yield* UiThemeService;
            const themeRepository = yield* UiThemeRepository;
            const undo = yield* runFromSystemTheme({ accent: 'teal' });

            yield* service.updatePalette(
                undo.appliedSelection,
                { roles: { [ColorRoleEnum.ACCENT]: parseColor('red') ?? undo.appliedPalette.roles[ColorRoleEnum.ACCENT] } },
                ThemeModeEnum.LIGHT
            );

            const before = yield* readSettings;

            expect(yield* service.restore(undo)).toBe(false);
            expect(yield* readSettings).toEqual(before);
            expect((yield* themeRepository.findById(undo.createdCustomThemeIds[0] ?? 0)) ?? null).not.toBeNull();
        }).pipe(Effect.provide(toolsLayer))
    );

    it.effect('does nothing when the selection changed after the tool ran', () =>
        Effect.gen(function* () {
            const service = yield* UiThemeService;
            const undo = yield* runFromSystemTheme({ preset: 'MIDNIGHT' });

            yield* service.select({ presetKey: ThemePresetEnum.DEFAULT_LIGHT });

            expect(yield* service.restore(undo)).toBe(false);
            expect((yield* readSettings).activeThemeKey).toBe(ThemePresetEnum.DEFAULT_LIGHT);
        }).pipe(Effect.provide(toolsLayer))
    );

    it.effect('keeps text readable on a dark background and derives the grouped and elevated surfaces', () =>
        Effect.gen(function* () {
            const update = yield* UpdateThemeTool;
            const reader = yield* FinanceThemeReader;
            const service = yield* UiThemeService;

            yield* service.select({ presetKey: ThemePresetEnum.DEFAULT_LIGHT });
            yield* update.run({ background: '#101828' });

            const { roles } = (yield* reader.read()).active.palette;

            expect(roles[ColorRoleEnum.BACKGROUND]).toEqual(parseColor('#101828'));
            expect(roles[ColorRoleEnum.GROUPED_BACKGROUND]).toEqual(parseColor('#101828'));
            expect(relativeLuminance(roles[ColorRoleEnum.ELEVATED_SURFACE])).toBeGreaterThan(
                relativeLuminance(roles[ColorRoleEnum.BACKGROUND])
            );
            expect(contrastRatio(roles[ColorRoleEnum.TEXT], roles[ColorRoleEnum.BACKGROUND])).toBeGreaterThanOrEqual(4.5);
            expect(contrastRatio(roles[ColorRoleEnum.TEXT_SECONDARY], roles[ColorRoleEnum.ELEVATED_SURFACE])).toBeGreaterThanOrEqual(4.5);
        }).pipe(Effect.provide(toolsLayer))
    );

    it.effect('clears the step overrides of the scale it changes', () =>
        Effect.gen(function* () {
            const update = yield* UpdateThemeTool;
            const reader = yield* FinanceThemeReader;
            const service = yield* UiThemeService;

            yield* service.select({ presetKey: ThemePresetEnum.DEFAULT_LIGHT });

            const customThemeId = yield* service.updatePalette(
                { presetKey: ThemePresetEnum.DEFAULT_LIGHT },
                { scales: { overrides: { 'radius-md': 20, 'text-sm': 15 } } },
                ThemeModeEnum.LIGHT
            );

            yield* update.run({ radius: 'SHARP' });

            const { scales } = (yield* reader.read()).active.palette;

            expect(scales.radius).toBe(0.3);
            expect(scales.overrides).toEqual({ 'text-sm': 15 });
            expect((yield* reader.read()).active.selection).toEqual({ customThemeId });
        }).pipe(Effect.provide(toolsLayer))
    );

    it.effect('rejects an unreadable color without touching anything', () =>
        Effect.gen(function* () {
            const update = yield* UpdateThemeTool;
            const settingsRepository = yield* SettingsRepository;
            const before = yield* settingsRepository.getSettings();
            const result = yield* update.run({ accent: 'not-a-color' });

            expect(result.note).toBe('COLOR_NOT_RECOGNIZED_ASK_FOR_HEX_OR_NAME');
            expect(result.themeUndo).toBeUndefined();
            expect(result.summary).toContainEqual({ key: 'invalid', value: 'accent' });
            expect(yield* settingsRepository.getSettings()).toEqual(before);
        }).pipe(Effect.provide(toolsLayer))
    );

    it.effect('reports when nothing was asked for', () =>
        Effect.gen(function* () {
            const update = yield* UpdateThemeTool;
            const result = yield* update.run({});

            expect(result.note).toBe('NO_THEME_CHANGE_REQUESTED');
            expect(result.themeUndo).toBeUndefined();
        }).pipe(Effect.provide(toolsLayer))
    );

    it.effect('fails decoding for a value outside the enum', () =>
        Effect.gen(function* () {
            const update = yield* UpdateThemeTool;
            const error = yield* Effect.flip(update.run({ radius: 'HUGE' }));

            expect(error._tag).toBe('SchemaError');
        }).pipe(Effect.provide(toolsLayer))
    );

    it.effect('describes the active theme with hex colors and scale levels', () =>
        Effect.gen(function* () {
            const describeTool = yield* DescribeThemeTool;
            const service = yield* UiThemeService;

            yield* service.select({ presetKey: ThemePresetEnum.DEFAULT_LIGHT });

            const result = yield* describeTool.run({});

            expect(result.summary).toEqual([
                { key: 'theme', value: 'Default Light' },
                { key: 'mode', value: 'light' },
                { key: 'accent', value: '#2B7FFF' },
                { key: 'background', value: '#FFFFFF' },
                { key: 'text', value: '#000000' },
                { key: 'positive', value: '#10B981' },
                { key: 'negative', value: '#EF4444' },
                { key: 'warning', value: '#F0B100' },
                { key: 'roundness', value: 'default' },
                { key: 'spacing', value: 'default' },
                { key: 'text_size', value: 'default' }
            ]);
            expect(result.themeUndo).toBeUndefined();
        }).pipe(Effect.provide(toolsLayer))
    );

    it.effect('runs through the chat engine: the update carries themeUndo and adds no source', () =>
        Effect.gen(function* () {
            const update = yield* UpdateThemeTool;
            const describeTool = yield* DescribeThemeTool;
            const service = yield* UiThemeService;

            yield* service.select({ presetKey: ThemePresetEnum.DEFAULT_SYSTEM });

            const outputs: string[] = [];
            const scripted = makeScriptedModel(
                makeToolCallingRespond([{ name: 'UPDATE_THEME', argumentsJson: '{"color":"Teal","corners":"rounded"}' }], 'Done.', outputs)
            );
            const events = yield* runAsk(scripted, [update, describeTool]);
            const done = events.at(-1);

            expect(outputs[0]).toContain('applied: accent, radius');
            expect(done).toMatchObject({
                type: FinanceChatEventEnum.ANSWER_DONE,
                text: 'Done.',
                sources: [],
                themeUndo: { previousSelection: { presetKey: ThemePresetEnum.DEFAULT_SYSTEM } }
            });
        }).pipe(Effect.provide(toolsLayer))
    );
});
