import { UiThemeService, UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';

import { ActionsMenuItem } from '../../../@generic/component/actions-menu-item/actions-menu-item';
import { AppearancePageSelector } from '../../../app/(tabs)/settings/appearance/appearance-page.selector';
import { runUiThemeAction } from '../../utils/run-ui-theme-action.util';

import type { UiThemeEntityInterface } from '@budgie/contracts';

interface Props {
    readonly themeId: UiThemeEntityInterface['id'];
}

export const ThemeDuplicateMenuItem = ({ themeId }: Props) => {
    const { t } = useLingui();

    const handlePress = () => {
        runUiThemeAction(
            Effect.flatMap(UiThemeService, uiThemeService => uiThemeService.duplicate(themeId)),
            t`Could not duplicate theme`
        );
    };

    return (
        <ActionsMenuItem
            icon={UserIconNameEnum.Copy}
            label={t`Duplicate`}
            onPress={handlePress}
            testID={AppearancePageSelector.MenuDuplicate}
        />
    );
};
