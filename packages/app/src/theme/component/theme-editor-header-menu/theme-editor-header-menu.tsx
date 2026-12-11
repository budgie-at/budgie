import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { use } from 'react';

import { isDefined } from '@rnw-community/shared';

import { ActionsMenuItem } from '../../../@generic/component/actions-menu-item/actions-menu-item';
import { ActionsMenu } from '../../../@generic/component/actions-menu/actions-menu';
import { Icon } from '../../../@generic/component/icon/icon';
import { THEME_PRESET_TITLE } from '../../constant/theme-preset-title.constant';
import { ThemeEditorContext } from '../../context/theme-editor.context';
import { ThemeEditorSelector } from '../theme-editor-screen/theme-editor.selector';

export const ThemeEditorHeaderMenu = () => {
    const { t } = useLingui();
    const { source, resetToBase } = use(ThemeEditorContext);
    const baseName = t(THEME_PRESET_TITLE[source.basePresetKey]);

    if (!isDefined(source.customThemeId)) {
        return null;
    }

    return (
        <ActionsMenu
            accessibilityLabel={t`More actions`}
            triggerTestID={ThemeEditorSelector.MenuButton}
            triggerClassName="min-h-[44px] min-w-[44px] items-center justify-center"
            trigger={<Icon icon={UserIconNameEnum.Ellipsis} size={24} className="text-primary" />}
        >
            <ActionsMenuItem
                icon={UserIconNameEnum.RefreshCcw}
                label={t`Reset to ${baseName}`}
                onPress={resetToBase}
                testID={ThemeEditorSelector.ResetToBaseItem}
            />
        </ActionsMenu>
    );
};
