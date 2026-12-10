import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';

import { ActionsMenuItem } from '../../../@generic/component/actions-menu-item/actions-menu-item';
import { AppearancePageSelector } from '../../../app/(tabs)/settings/appearance/appearance-page.selector';
import { runUiThemeAction } from '../../utils/run-ui-theme-action.util';

import type { UiThemeEntityInterface } from '@budgie/contracts';

interface Props {
    readonly theme: Pick<UiThemeEntityInterface, 'id'>;
}

export const ThemeDeleteMenuItem = ({ theme }: Props) => {
    const { t } = useLingui();

    const handlePress = () => {
        runUiThemeAction(uiThemeService => uiThemeService.delete(theme.id), t`Could not delete theme`);
    };

    return (
        <ActionsMenuItem
            icon={UserIconNameEnum.Trash2}
            label={t`Delete`}
            onPress={handlePress}
            variant="destructive"
            testID={AppearancePageSelector.MenuDelete}
        />
    );
};
