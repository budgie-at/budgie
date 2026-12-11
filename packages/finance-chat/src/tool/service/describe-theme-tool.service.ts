import { ColorRoleEnum, rgbaToHex, ThemeModeEnum } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { FinanceChatToolEnum } from '../../engine/enum/finance-chat-tool.enum';
import { makeFinanceToolDefinition } from '../../engine/utils/make-finance-tool-definition.util';
import { FINANCE_TOOL_DESCRIPTION } from '../constant/finance-tool-text.constant';
import { THEME_DENSITY_MULTIPLIER, THEME_RADIUS_MULTIPLIER, THEME_TEXT_SIZE_MULTIPLIER } from '../constant/theme-level-multiplier.constant';

import { FinanceThemeReader } from './finance-theme-reader.service';

import type { FinanceToolResultInterface } from '../../engine/interface/finance-tool-result.interface';

export class DescribeThemeTool extends Context.Service<DescribeThemeTool>()('@budgie/finance-chat/DescribeThemeTool', {
    make: Effect.gen(function* () {
        const themeReader = yield* FinanceThemeReader;

        const nearestLevel = (multiplier: number, levels: Readonly<Record<string, number>>): string =>
            Object.entries(levels)
                .reduce(
                    (closest, [level, value]) =>
                        Math.abs(value - multiplier) < Math.abs(closest.value - multiplier) ? { level, value } : closest,
                    { level: 'DEFAULT', value: 1 }
                )
                .level.toLowerCase();

        return makeFinanceToolDefinition(
            FinanceChatToolEnum.DESCRIBE_THEME,
            FINANCE_TOOL_DESCRIPTION[FinanceChatToolEnum.DESCRIBE_THEME],
            Schema.Struct({}),
            Effect.fn('DescribeThemeTool.run')(function* () {
                const { active } = yield* themeReader.read();
                const { roles, scales } = active.palette;
                const result: FinanceToolResultInterface = {
                    summary: [
                        { key: 'theme', value: active.name },
                        { key: 'mode', value: active.mode === ThemeModeEnum.DARK ? 'dark' : 'light' },
                        { key: 'accent', value: rgbaToHex(roles[ColorRoleEnum.ACCENT]) },
                        { key: 'background', value: rgbaToHex(roles[ColorRoleEnum.BACKGROUND]) },
                        { key: 'text', value: rgbaToHex(roles[ColorRoleEnum.TEXT]) },
                        { key: 'positive', value: rgbaToHex(roles[ColorRoleEnum.POSITIVE]) },
                        { key: 'negative', value: rgbaToHex(roles[ColorRoleEnum.NEGATIVE]) },
                        { key: 'warning', value: rgbaToHex(roles[ColorRoleEnum.WARNING]) },
                        { key: 'roundness', value: nearestLevel(scales.radius, THEME_RADIUS_MULTIPLIER) },
                        { key: 'spacing', value: nearestLevel(scales.spacing, THEME_DENSITY_MULTIPLIER) },
                        { key: 'text_size', value: nearestLevel(scales.text, THEME_TEXT_SIZE_MULTIPLIER) }
                    ],
                    rows: [],
                    resolvedPeriod: null,
                    periods: [],
                    resolvedNames: [],
                    note: null
                };

                return result;
            })
        );
    })
}) {
    static readonly layer = Layer.effect(DescribeThemeTool, DescribeThemeTool.make).pipe(Layer.provide(FinanceThemeReader.layer));
}
