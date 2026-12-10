import { Trans, useLingui } from '@lingui/react/macro';
import { Text } from 'react-native';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';

interface Props {
    readonly label: string;
    readonly onPress: () => void;
    readonly testID: string;
}

export const ThemeEditorResetButton = ({ label, onPress, testID }: Props) => {
    const { t } = useLingui();

    return (
        <HapticPressable accessibilityRole="button" accessibilityLabel={t`Reset ${label}`} hitSlop={8} onPress={onPress} testID={testID}>
            <Text className="text-sm font-semibold text-default-foreground">
                <Trans>Reset</Trans>
            </Text>
        </HapticPressable>
    );
};
