import { ThemePresetEnum, UiThemeService, UserIconNameEnum, logAndContinue } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { View } from 'react-native';

import { CircleIcon } from '../../../@generic/component/circle-icon/circle-icon';
import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { RadioOptionRow } from '../../../@generic/component/radio-option-row/radio-option-row';
import { SegmentedTabs } from '../../../@generic/component/segmented-tabs/segmented-tabs';
import { TONAL_DISC_BACKGROUND } from '../../../@generic/constant/tonal-disc-background.constant';
import { useIsAccessibilityTextSize } from '../../../@generic/hook/use-is-accessibility-text-size.hook';
import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { toastOnFailure } from '../../../@generic/utils/toast-on-failure.util';
import { useSetting } from '../../hook/use-setting.hook';

interface Props {
    readonly testID: string;
}

export const ThemeSwitch = ({ testID }: Props) => {
    const { t } = useLingui();
    const activeThemeKey = useSetting('activeThemeKey');
    const isAccessibilityTextSize = useIsAccessibilityTextSize();

    const options = [
        { value: ThemePresetEnum.DEFAULT_SYSTEM, label: t`Automatic` },
        { value: ThemePresetEnum.DEFAULT_LIGHT, label: t`Light` },
        { value: ThemePresetEnum.DEFAULT_DARK, label: t`Dark` }
    ];
    const handleChange = (next: ThemePresetEnum) =>
        void appRuntime.runFork(
            logAndContinue(
                Effect.flatMap(UiThemeService, uiThemeService => uiThemeService.select({ presetKey: next })).pipe(
                    toastOnFailure(t`Could not update settings`)
                )
            )
        );
    const handleSystemPress = () => void handleChange(ThemePresetEnum.DEFAULT_SYSTEM);
    const handleLightPress = () => void handleChange(ThemePresetEnum.DEFAULT_LIGHT);
    const handleDarkPress = () => void handleChange(ThemePresetEnum.DEFAULT_DARK);
    const radioRows = (
        <>
            <RadioOptionRow
                label={t`Automatic`}
                isSelected={activeThemeKey === ThemePresetEnum.DEFAULT_SYSTEM}
                onPress={handleSystemPress}
            />
            <RadioOptionRow label={t`Light`} isSelected={activeThemeKey === ThemePresetEnum.DEFAULT_LIGHT} onPress={handleLightPress} />
            <RadioOptionRow label={t`Dark`} isSelected={activeThemeKey === ThemePresetEnum.DEFAULT_DARK} onPress={handleDarkPress} />
        </>
    );
    const picker = isAccessibilityTextSize ? radioRows : <SegmentedTabs options={options} value={activeThemeKey} onChange={handleChange} />;

    return (
        <GroupedListRow
            testID={testID}
            left={
                <View className="self-start">
                    <CircleIcon
                        icon={UserIconNameEnum.SunMoon}
                        variant="ghost"
                        size={36}
                        iconSize={18}
                        radius={18}
                        border={false}
                        className={TONAL_DISC_BACKGROUND.ghost}
                    />
                </View>
            }
            title={t`Appearance`}
            subtitle={<View className="pt-xs">{picker}</View>}
        />
    );
};
