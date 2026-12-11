import {
    ColorRoleEnum,
    Db,
    generatePaletteFromAccent,
    isCustomThemeSelection,
    mixColors,
    parseColor,
    relativeLuminance,
    repairContrast,
    resolvePresetMode,
    resolvePresetPalette,
    rgb,
    ThemePresetEnum,
    UiThemeService
} from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { isDefined, isNotEmptyArray, isNotEmptyString, isString } from '@rnw-community/shared';

import { FinanceChatToolEnum } from '../../engine/enum/finance-chat-tool.enum';
import { makeFinanceToolDefinition } from '../../engine/utils/make-finance-tool-definition.util';
import { FINANCE_TOOL_ARGUMENT, FINANCE_TOOL_DESCRIPTION, FINANCE_TOOL_NOTE } from '../constant/finance-tool-text.constant';
import { THEME_DENSITY_MULTIPLIER, THEME_RADIUS_MULTIPLIER, THEME_TEXT_SIZE_MULTIPLIER } from '../constant/theme-level-multiplier.constant';
import { ThemeDensityLevelEnum } from '../enum/theme-density-level.enum';
import { ThemeRadiusLevelEnum } from '../enum/theme-radius-level.enum';
import { ThemeTextSizeLevelEnum } from '../enum/theme-text-size-level.enum';

import { FinanceThemeReader } from './finance-theme-reader.service';

import type { FinanceToolFieldInterface } from '../../engine/interface/finance-tool-field.interface';
import type { FinanceToolResultInterface } from '../../engine/interface/finance-tool-result.interface';
import type {
    ActiveThemeInterface,
    RgbaColorInterface,
    ThemePaletteInterface,
    ThemePalettePatchInterface,
    ThemeScalesInterface,
    ThemeUndoInterface
} from '@budgie/contracts';

export class UpdateThemeTool extends Context.Service<UpdateThemeTool>()('@budgie/finance-chat/UpdateThemeTool', {
    make: Effect.gen(function* () {
        const themeReader = yield* FinanceThemeReader;
        const uiThemeService = yield* UiThemeService;
        const darkLuminanceThreshold = 0.5;
        const groupedLightening = 0.05;
        const elevatedDarkening = 0.11;
        const white = rgb(255, 255, 255);
        const black = rgb(0, 0, 0);
        const argumentsSchema = Schema.Struct({
            preset: Schema.optionalKey(Schema.Enum(ThemePresetEnum).annotate({ description: FINANCE_TOOL_ARGUMENT.THEME_PRESET })),
            accent: Schema.optionalKey(Schema.String.annotate({ description: FINANCE_TOOL_ARGUMENT.THEME_ACCENT })),
            background: Schema.optionalKey(Schema.String.annotate({ description: FINANCE_TOOL_ARGUMENT.THEME_BACKGROUND })),
            text: Schema.optionalKey(Schema.String.annotate({ description: FINANCE_TOOL_ARGUMENT.THEME_TEXT })),
            positive: Schema.optionalKey(Schema.String.annotate({ description: FINANCE_TOOL_ARGUMENT.THEME_POSITIVE })),
            negative: Schema.optionalKey(Schema.String.annotate({ description: FINANCE_TOOL_ARGUMENT.THEME_NEGATIVE })),
            warning: Schema.optionalKey(Schema.String.annotate({ description: FINANCE_TOOL_ARGUMENT.THEME_WARNING })),
            radius: Schema.optionalKey(Schema.Enum(ThemeRadiusLevelEnum).annotate({ description: FINANCE_TOOL_ARGUMENT.THEME_RADIUS })),
            density: Schema.optionalKey(Schema.Enum(ThemeDensityLevelEnum).annotate({ description: FINANCE_TOOL_ARGUMENT.THEME_DENSITY })),
            textSize: Schema.optionalKey(
                Schema.Enum(ThemeTextSizeLevelEnum).annotate({ description: FINANCE_TOOL_ARGUMENT.THEME_TEXT_SIZE })
            )
        });

        const buildResult = (
            summary: readonly FinanceToolFieldInterface[],
            note: string | null,
            themeUndo: ThemeUndoInterface | null = null
        ): FinanceToolResultInterface => ({
            summary,
            rows: [],
            resolvedPeriod: null,
            periods: [],
            resolvedNames: [],
            note,
            ...(isDefined(themeUndo) && { themeUndo })
        });

        const expandBackground = (background: RgbaColorInterface) => {
            const opaque = { ...background, alpha: 1 };
            const isDark = relativeLuminance(opaque) < darkLuminanceThreshold;

            return {
                [ColorRoleEnum.BACKGROUND]: opaque,
                [ColorRoleEnum.GROUPED_BACKGROUND]: isDark ? opaque : mixColors(opaque, black, groupedLightening),
                [ColorRoleEnum.ELEVATED_SURFACE]: isDark ? mixColors(opaque, white, elevatedDarkening) : opaque
            };
        };

        const colorArguments = ['accent', 'background', 'text', 'positive', 'negative', 'warning'] as const;
        const directRoleArguments = [
            ['text', ColorRoleEnum.TEXT],
            ['positive', ColorRoleEnum.POSITIVE],
            ['negative', ColorRoleEnum.NEGATIVE],
            ['warning', ColorRoleEnum.WARNING]
        ] as const;
        const changeLabels = [
            ['preset', 'theme'],
            ['accent', 'accent'],
            ['background', 'background'],
            ['text', 'text'],
            ['positive', 'positive'],
            ['negative', 'negative'],
            ['warning', 'warning'],
            ['radius', 'radius'],
            ['density', 'density'],
            ['textSize', 'text size']
        ] as const;
        const scaleOverridePrefixes = {
            radius: ['radius-'],
            density: ['padding-', 'margin-', 'gap-'],
            textSize: ['text-']
        } as const;

        const isProvided = (value: unknown): boolean => (isString(value) ? isNotEmptyString(value) : isDefined(value));

        const readColors = (args: typeof argumentsSchema.Type) =>
            new Map(
                colorArguments.flatMap(key => {
                    const value = args[key];

                    return isNotEmptyString(value) ? [[key, parseColor(value)] as const] : [];
                })
            );

        const buildDraftPalette = (
            palette: ThemePaletteInterface,
            colors: ReadonlyMap<(typeof colorArguments)[number], RgbaColorInterface | null>
        ): ThemePaletteInterface => {
            const accent = colors.get('accent');
            const background = colors.get('background');
            const accentPalette = isDefined(accent) ? generatePaletteFromAccent(palette, accent) : palette;
            const directRoles = directRoleArguments.flatMap(([key, role]) => {
                const color = colors.get(key);

                return isDefined(color) ? [[role, { ...color, alpha: 1 }] as const] : [];
            });

            return {
                ...accentPalette,
                roles: {
                    ...accentPalette.roles,
                    ...(isDefined(background) && expandBackground(background)),
                    ...Object.fromEntries(directRoles)
                }
            };
        };

        const buildScalePatch = (args: typeof argumentsSchema.Type, scales: ThemeScalesInterface): Partial<ThemeScalesInterface> => {
            const clearedPrefixes = [
                ...(isDefined(args.radius) ? scaleOverridePrefixes.radius : []),
                ...(isDefined(args.density) ? scaleOverridePrefixes.density : []),
                ...(isDefined(args.textSize) ? scaleOverridePrefixes.textSize : [])
            ];

            return {
                ...(isDefined(args.radius) && { radius: THEME_RADIUS_MULTIPLIER[args.radius] }),
                ...(isDefined(args.density) && { spacing: THEME_DENSITY_MULTIPLIER[args.density] }),
                ...(isDefined(args.textSize) && { text: THEME_TEXT_SIZE_MULTIPLIER[args.textSize] }),
                ...(isNotEmptyArray(clearedPrefixes) && {
                    overrides: Object.fromEntries(
                        Object.entries(scales.overrides).filter(([key]) => !clearedPrefixes.some(prefix => key.startsWith(prefix)))
                    )
                })
            };
        };

        const describeApplied = Effect.fnUntraced(function* (
            changedNames: readonly string[],
            previous: Pick<ThemeUndoInterface, 'createdCustomThemeIds' | 'previousPalette' | 'previousSelection'>
        ) {
            const { active } = yield* themeReader.read();
            const themeUndo: ThemeUndoInterface = { ...previous, appliedSelection: active.selection, appliedPalette: active.palette };

            return buildResult(
                [
                    { key: 'applied', value: changedNames.join(', ') },
                    { key: 'theme', value: active.name }
                ],
                null,
                themeUndo
            );
        });

        const applyTheme = Effect.fnUntraced(function* (args: typeof argumentsSchema.Type) {
            const colors = readColors(args);
            const invalidColors = [...colors].flatMap(([key, color]) => (isDefined(color) ? [] : [key]));
            const changedNames = changeLabels.flatMap(([key, label]) => (isProvided(args[key]) ? [label] : []));

            if (!isNotEmptyArray(changedNames)) {
                return buildResult([], FINANCE_TOOL_NOTE.NO_THEME_CHANGE);
            }

            if (isNotEmptyArray(invalidColors)) {
                return buildResult([{ key: 'invalid', value: invalidColors.join(', ') }], FINANCE_TOOL_NOTE.INVALID_COLOR);
            }

            const { active, systemMode } = yield* themeReader.read();
            const target: Pick<ActiveThemeInterface, 'selection' | 'mode' | 'palette'> = isDefined(args.preset)
                ? {
                      selection: { presetKey: args.preset },
                      mode: resolvePresetMode(args.preset, systemMode),
                      palette: resolvePresetPalette(args.preset, resolvePresetMode(args.preset, systemMode))
                  }
                : active;
            const hasRoleChange = [...colors.values()].some(isDefined);
            const hasScaleChange = isDefined(args.radius) || isDefined(args.density) || isDefined(args.textSize);
            const undoSnapshot = {
                previousSelection: active.selection,
                previousPalette: active.palette,
                createdCustomThemeIds: []
            };

            if (isDefined(args.preset) && !hasRoleChange && !hasScaleChange) {
                yield* uiThemeService.select(target.selection);

                return yield* describeApplied(changedNames, undoSnapshot);
            }

            const draft = buildDraftPalette(target.palette, colors);
            const repaired = hasRoleChange
                ? yield* repairContrast(draft).pipe(
                      Effect.asSome,
                      Effect.catchTag('ThemeContrastError', () => Effect.succeedNone)
                  )
                : Option.some(draft);

            if (Option.isNone(repaired)) {
                return buildResult([], FINANCE_TOOL_NOTE.THEME_UNREADABLE);
            }

            const patch: ThemePalettePatchInterface = {
                ...(hasRoleChange && { roles: repaired.value.roles }),
                ...(colors.has('accent') && {
                    overrides: Object.fromEntries(Object.keys(target.palette.overrides).map(key => [key, null]))
                }),
                ...(hasScaleChange && { scales: buildScalePatch(args, target.palette.scales) })
            };
            const customThemeId = yield* uiThemeService.updatePalette(target.selection, patch, target.mode);

            return yield* describeApplied(changedNames, {
                ...undoSnapshot,
                createdCustomThemeIds: isCustomThemeSelection(target.selection) ? [] : [customThemeId]
            });
        });

        return makeFinanceToolDefinition(
            FinanceChatToolEnum.UPDATE_THEME,
            FINANCE_TOOL_DESCRIPTION[FinanceChatToolEnum.UPDATE_THEME],
            argumentsSchema,
            Effect.fn('UpdateThemeTool.run')(function* (args: typeof argumentsSchema.Type) {
                return yield* Db.transaction(applyTheme(args)).pipe(Effect.catchTag('UiThemeNotFoundError', Effect.die));
            })
        );
    })
}) {
    static readonly layer = Layer.effect(UpdateThemeTool, UpdateThemeTool.make).pipe(
        Layer.provide([FinanceThemeReader.layer, UiThemeService.layer])
    );
}
