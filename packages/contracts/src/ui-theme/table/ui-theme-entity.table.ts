import { sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { convertEnumToDrizzleEnum } from '../../@generic/utils/convert-enum-to-drizzle-enum.util';
import { withBaseEntityTableColumns } from '../../@generic/utils/with-base-entity-table-columns.util';
import { ThemeModeEnum } from '../../theme/enum/theme-mode.enum';
import { ThemePresetEnum } from '../../theme/enum/theme-preset.enum';

export const UiThemeEntityTable = sqliteTable(
    'ui_theme',
    withBaseEntityTableColumns({
        name: text('name').notNull(),
        basePresetKey: text('base_preset_key', { enum: convertEnumToDrizzleEnum(ThemePresetEnum) })
            .notNull()
            .$type<ThemePresetEnum>(),
        mode: text('mode', { enum: convertEnumToDrizzleEnum(ThemeModeEnum) })
            .notNull()
            .$type<ThemeModeEnum>(),
        palette: text('palette').notNull()
    })
);
