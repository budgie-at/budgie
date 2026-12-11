import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';

import { ActionsMenuItem } from '../../../@generic/component/actions-menu-item/actions-menu-item';
import { AppearancePageSelector } from '../../../app/(tabs)/settings/appearance/appearance-page.selector';
import { runUiThemeAction } from '../../utils/run-ui-theme-action.util';

interface Props {
    readonly themeId: number;
}

export const ThemeDuplicateMenuItem = ({ themeId }: Props) => {
    const { t } = useLingui();

    const handlePress = () => {
        runUiThemeAction(uiThemeService => uiThemeService.duplicate(themeId), t`Could not duplicate theme`);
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
