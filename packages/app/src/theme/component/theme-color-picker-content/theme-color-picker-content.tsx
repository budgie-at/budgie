import { parseColor, rgbaToHex } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { useState } from 'react';
import { View } from 'react-native';
import ColorPicker, { HueSlider, OpacitySlider, Panel1, Swatches } from 'reanimated-color-picker';

import { isDefined } from '@rnw-community/shared';

import { FilterSheetApply } from '../../../@generic/component/filter-sheet/filter-sheet-apply/filter-sheet-apply';
import { FilterSheetFooter } from '../../../@generic/component/filter-sheet/filter-sheet-footer/filter-sheet-footer';
import { FilterSheetHeader } from '../../../@generic/component/filter-sheet/filter-sheet-header/filter-sheet-header';
import { Input } from '../../../@generic/component/input/input';
import { SheetSurface } from '../../../@generic/component/sheet-surface/sheet-surface';
import { useMorphingSheetCommit } from '../../../@generic/hook/use-morphing-sheet-commit.hook';

import { ThemeColorPickerSelector } from './theme-color-picker.selector';

import type { ModalResult } from '../../../@generic/type/modal-result.type';
import type { RgbaColorInterface } from '@budgie/contracts';
import type { ColorFormatsObject } from 'reanimated-color-picker';

interface Props {
    readonly title: string;
    readonly color: RgbaColorInterface;
    readonly swatches: readonly string[];
    readonly onCommit: (result: ModalResult<'/theme-color-picker'>) => void;
}

const PICKER_STYLE = { gap: 16 };
const PANEL_STYLE = { borderRadius: 16, height: 200 };
const SWATCH_STYLE = { borderRadius: 12, height: 28, width: 28 };

export const ThemeColorPickerContent = ({ title, color, swatches, onCommit }: Props) => {
    const { t } = useLingui();
    const [current, setCurrent] = useState(color);
    const [hexText, setHexText] = useState(rgbaToHex(color));
    const commit = useMorphingSheetCommit(onCommit);
    const hasOpacity = color.alpha < 1;
    const swatchColors = [...swatches];

    const handleComplete = ({ hex }: ColorFormatsObject) => {
        const parsed = parseColor(hex);

        if (isDefined(parsed)) {
            setCurrent(parsed);
            setHexText(rgbaToHex(parsed));
        }
    };

    const handleHexChange = (text: string) => {
        const parsed = parseColor(text);

        setHexText(text);

        if (isDefined(parsed)) {
            setCurrent(parsed);
        }
    };

    const handleApply = () => void commit({ color: current });

    return (
        <SheetSurface className="flex-none pt-lg" contentClassName="flex-none" header={<FilterSheetHeader title={title} />}>
            <View className="gap-y-4xl px-7xl pt-md pb-[16px]">
                <ColorPicker value={rgbaToHex(current)} onCompleteJS={handleComplete} style={PICKER_STYLE}>
                    <Panel1 style={PANEL_STYLE} />
                    <HueSlider />
                    {hasOpacity ? <OpacitySlider /> : null}
                    <Swatches colors={swatchColors} swatchStyle={SWATCH_STYLE} />
                </ColorPicker>
                <Input
                    value={hexText}
                    onChangeText={handleHexChange}
                    size="md"
                    autoCapitalize="characters"
                    autoCorrect={false}
                    maxLength={9}
                    returnKeyType="done"
                    accessibilityLabel={t`Hex color`}
                    testID={ThemeColorPickerSelector.HexInput}
                />
            </View>

            <FilterSheetFooter>
                <FilterSheetApply onApply={handleApply} label={t`Done`} testID={ThemeColorPickerSelector.ApplyButton} />
            </FilterSheetFooter>
        </SheetSurface>
    );
};
