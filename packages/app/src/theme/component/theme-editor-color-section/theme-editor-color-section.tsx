import { useLingui } from '@lingui/react/macro';

import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { COLOR_ROLE_SECTION_ROLES } from '../../constant/color-role-section-roles.constant';
import { COLOR_ROLE_SECTION_TITLE } from '../../constant/color-role-section-title.constant';
import { ThemeEditorColorRow } from '../theme-editor-color-row/theme-editor-color-row';

import type { ColorRoleSectionEnum } from '../../enum/color-role-section.enum';

interface Props {
    readonly section: ColorRoleSectionEnum;
}

export const ThemeEditorColorSection = ({ section }: Props) => {
    const { t } = useLingui();

    return (
        <GroupedListSection title={t(COLOR_ROLE_SECTION_TITLE[section])}>
            {COLOR_ROLE_SECTION_ROLES[section].map(role => (
                <ThemeEditorColorRow key={role} role={role} />
            ))}
        </GroupedListSection>
    );
};
