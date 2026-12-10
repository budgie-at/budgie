import { useLingui } from '@lingui/react/macro';
import { use } from 'react';
import { View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { Input } from '../../../@generic/component/input/input';
import { THEME_SCALE_SLIDERS } from '../../constant/theme-scale-sliders.constant';
import { ThemeEditorContext } from '../../context/theme-editor.context';
import { parseScaleStepInput } from '../../utils/parse-scale-step-input.util';
import { resolveScaleStepKey } from '../../utils/resolve-scale-step-key.util';
import { ThemeEditorResetButton } from '../theme-editor-reset-button/theme-editor-reset-button';
import { ThemeEditorSelector } from '../theme-editor-screen/theme-editor.selector';

import type { NativeSyntheticEvent, TextInputEndEditingEventData } from 'react-native';

interface Props {
    readonly name: string;
}

export const ThemeEditorAdvancedScaleRow = ({ name }: Props) => {
    const { t } = useLingui();
    const { palette, commit } = use(ThemeEditorContext);
    const override = palette.scales.overrides[name];
    const sliderTitle = t(THEME_SCALE_SLIDERS[resolveScaleStepKey(name)].title);
    const autoLabel = t`Auto (from ${sliderTitle})`;
    const subtitle = isDefined(override) ? t`${override} px` : autoLabel;
    const defaultValue = isDefined(override) ? String(override) : '';

    const handleEndEditing = (event: NativeSyntheticEvent<TextInputEndEditingEventData>) => {
        const pixels = parseScaleStepInput(event.nativeEvent.text);

        if (isDefined(pixels) && pixels !== override) {
            commit({ scales: { overrides: { ...palette.scales.overrides, [name]: pixels } } });
        }
    };

    const handleReset = () => {
        commit({ scales: { overrides: Object.fromEntries(Object.entries(palette.scales.overrides).filter(([step]) => step !== name)) } });
    };

    const resetButton = isDefined(override) ? (
        <ThemeEditorResetButton label={name} onPress={handleReset} testID={ThemeEditorSelector.AdvancedRowReset(name)} />
    ) : null;
    const accessory = (
        <View className="flex-row items-center gap-x-xl">
            <Input
                key={override ?? 'auto'}
                defaultValue={defaultValue}
                onEndEditing={handleEndEditing}
                keyboardType="decimal-pad"
                returnKeyType="done"
                placeholder={t`px`}
                className="w-[72px] text-right"
            />
            {resetButton}
        </View>
    );

    return <GroupedListRow title={name} subtitle={subtitle} right={accessory} testID={ThemeEditorSelector.AdvancedScaleRow(name)} />;
};
