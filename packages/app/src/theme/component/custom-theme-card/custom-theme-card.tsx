import { UiThemeService, UserIconNameEnum, resolveActiveTheme } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { useState } from 'react';

import { ActionsMenu } from '../../../@generic/component/actions-menu/actions-menu';
import { Icon } from '../../../@generic/component/icon/icon';
import { AppearancePageSelector } from '../../../app/(tabs)/settings/appearance/appearance-page.selector';
import { runUiThemeAction } from '../../utils/run-ui-theme-action.util';
import { ThemeCardTitle } from '../theme-card-title/theme-card-title';
import { ThemeDeleteMenuItem } from '../theme-delete-menu-item/theme-delete-menu-item';
import { ThemeDuplicateMenuItem } from '../theme-duplicate-menu-item/theme-duplicate-menu-item';
import { ThemeNameInput } from '../theme-name-input/theme-name-input';
import { ThemePreviewCard } from '../theme-preview-card/theme-preview-card';
import { ThemeRenameMenuItem } from '../theme-rename-menu-item/theme-rename-menu-item';

import type { UiThemeEntityInterface } from '@budgie/contracts';

interface Props {
    readonly theme: UiThemeEntityInterface;
    readonly isSelected: boolean;
}

export const CustomThemeCard = ({ theme, isSelected }: Props) => {
    const { t } = useLingui();
    const [isRenaming, setIsRenaming] = useState(false);
    const resolved = resolveActiveTheme({ activeThemeKey: theme.basePresetKey, activeCustomThemeId: theme.id }, theme);

    const handlePress = () => {
        runUiThemeAction(
            Effect.flatMap(UiThemeService, uiThemeService => uiThemeService.select({ customThemeId: theme.id })),
            t`Could not change theme`
        );
    };
    const handleRename = () => void setIsRenaming(true);
    const handleRenameDone = () => void setIsRenaming(false);

    const title = isRenaming ? <ThemeNameInput theme={theme} onDone={handleRenameDone} /> : <ThemeCardTitle title={theme.name} />;
    const menu = (
        <ActionsMenu
            accessibilityLabel={t`Theme options`}
            trigger={<Icon icon={UserIconNameEnum.Ellipsis} size={18} className="text-secondary-foreground" />}
            triggerTestID={AppearancePageSelector.CustomThemeMenu(theme.id)}
        >
            <ThemeRenameMenuItem onRename={handleRename} />
            <ThemeDuplicateMenuItem themeId={theme.id} />
            <ThemeDeleteMenuItem themeId={theme.id} />
        </ActionsMenu>
    );

    return (
        <ThemePreviewCard
            title={title}
            accessibilityLabel={theme.name}
            resolved={resolved}
            isSelected={isSelected}
            onPress={handlePress}
            testID={AppearancePageSelector.CustomTheme(theme.id)}
            trailing={menu}
        />
    );
};
