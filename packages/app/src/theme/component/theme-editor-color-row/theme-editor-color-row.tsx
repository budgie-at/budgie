import { rgbaToHex } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { use } from 'react';

import { isDefined } from '@rnw-community/shared';

import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { useOpenModal } from '../../../@generic/hook/use-open-modal/use-open-modal.hook';
import { COLOR_ROLE_LABEL } from '../../constant/color-role-label.constant';
import { ThemeEditorContext } from '../../context/theme-editor.context';
import { useThemeResetAccessibility } from '../../hook/use-theme-reset-accessibility.hook';
import { ThemeColorSwatch } from '../theme-color-swatch/theme-color-swatch';
import { ThemeEditorContrastBadge } from '../theme-editor-contrast-badge/theme-editor-contrast-badge';
import { ThemeEditorResetButton } from '../theme-editor-reset-button/theme-editor-reset-button';
import { ThemeEditorResettableRow } from '../theme-editor-resettable-row/theme-editor-resettable-row';
import { ThemeEditorSelector } from '../theme-editor-screen/theme-editor.selector';

import type { ColorRoleEnum } from '@budgie/contracts';

interface Props {
    readonly role: ColorRoleEnum;
}

export const ThemeEditorColorRow = ({ role }: Props) => {
    const { t } = useLingui();
    const { palette, source, swatches, commit } = use(ThemeEditorContext);
    const openColorPicker = useOpenModal('/theme-color-picker');
    const color = palette.roles[role];
    const baseColor = source.basePalette.roles[role];
    const label = t(COLOR_ROLE_LABEL[role]);
    const hex = rgbaToHex(color);

    const handlePress = () => {
        openColorPicker({ title: label, color, swatches }, result => {
            if (isDefined(result)) {
                commit({ roles: { [role]: result.color } });
            }
        });
    };

    const handleReset = () => {
        commit({ roles: { [role]: baseColor } });
    };

    const isOverridden =
        color.red !== baseColor.red || color.green !== baseColor.green || color.blue !== baseColor.blue || color.alpha !== baseColor.alpha;
    const resetButton = isOverridden ? (
        <ThemeEditorResetButton label={label} onPress={handleReset} testID={ThemeEditorSelector.ColorRowReset(role)} />
    ) : null;
    const resetAccessibility = useThemeResetAccessibility(label, isOverridden, handleReset);

    const pressableProps = {
        accessibilityRole: 'button',
        accessibilityLabel: `${label}, ${hex}`,
        ...resetAccessibility
    } as const;

    return (
        <ThemeEditorResettableRow resetButton={resetButton}>
            <GroupedListRow
                title={label}
                subtitle={hex}
                left={<ThemeColorSwatch color={hex} />}
                right={<ThemeEditorContrastBadge role={role} />}
                onPress={handlePress}
                testID={ThemeEditorSelector.ColorRow(role)}
                pressableProps={pressableProps}
            />
        </ThemeEditorResettableRow>
    );
};
