import { parseColor, rgbaToHex } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { use } from 'react';

import { isDefined } from '@rnw-community/shared';

import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { useOpenModal } from '../../../@generic/hook/use-open-modal/use-open-modal.hook';
import { COLOR_ROLE_LABEL } from '../../constant/color-role-label.constant';
import { DEFAULT_THEME_PICKER_COLOR } from '../../constant/default-theme-picker-color.constant';
import { ThemeEditorContext } from '../../context/theme-editor.context';
import { useThemeResetAccessibility } from '../../hook/use-theme-reset-accessibility.hook';
import { resolveTokenAutoSource } from '../../utils/resolve-token-auto-source.util';
import { ThemeColorSwatch } from '../theme-color-swatch/theme-color-swatch';
import { ThemeEditorResetButton } from '../theme-editor-reset-button/theme-editor-reset-button';
import { ThemeEditorResettableRow } from '../theme-editor-resettable-row/theme-editor-resettable-row';
import { ThemeEditorSelector } from '../theme-editor-screen/theme-editor.selector';

interface Props {
    readonly name: string;
}

export const ThemeEditorAdvancedColorRow = ({ name }: Props) => {
    const { t } = useLingui();
    const { palette, colors, swatches, commit } = use(ThemeEditorContext);
    const openColorPicker = useOpenModal('/theme-color-picker');
    const override = palette.overrides[name];
    const swatchColor = colors[`--color-${name}`] ?? 'transparent';
    const autoRole = resolveTokenAutoSource(name);
    const roleLabel = isDefined(autoRole) ? t(COLOR_ROLE_LABEL[autoRole]) : null;
    const autoLabel = isDefined(roleLabel) ? t`Auto (from ${roleLabel})` : t`Auto`;
    const subtitle = isDefined(override) ? rgbaToHex(override) : autoLabel;

    const handlePress = () => {
        openColorPicker({ title: name, color: parseColor(swatchColor) ?? DEFAULT_THEME_PICKER_COLOR, swatches }, result => {
            if (isDefined(result)) {
                commit({ overrides: { [name]: result.color } });
            }
        });
    };

    const handleReset = () => {
        commit({ overrides: { [name]: null } });
    };

    const resetButton = isDefined(override) ? (
        <ThemeEditorResetButton label={name} onPress={handleReset} testID={ThemeEditorSelector.AdvancedRowReset(name)} />
    ) : null;

    const resetAccessibility = useThemeResetAccessibility(name, isDefined(override), handleReset);

    return (
        <ThemeEditorResettableRow resetButton={resetButton}>
            <GroupedListRow
                title={name}
                subtitle={subtitle}
                left={<ThemeColorSwatch color={swatchColor} />}
                onPress={handlePress}
                testID={ThemeEditorSelector.AdvancedColorRow(name)}
                pressableProps={resetAccessibility}
            />
        </ThemeEditorResettableRow>
    );
};
