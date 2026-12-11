import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';

import { ActionsMenuItem } from '../../../@generic/component/actions-menu-item/actions-menu-item';
import { AppearancePageSelector } from '../../../app/(tabs)/settings/appearance/appearance-page.selector';

interface Props {
    readonly onRename: () => void;
}

export const ThemeRenameMenuItem = ({ onRename }: Props) => {
    const { t } = useLingui();

    return (
        <ActionsMenuItem icon={UserIconNameEnum.Pencil} label={t`Rename`} onPress={onRename} testID={AppearancePageSelector.MenuRename} />
    );
};
