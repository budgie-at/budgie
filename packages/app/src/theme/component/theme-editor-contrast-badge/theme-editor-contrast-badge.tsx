import { Trans } from '@lingui/react/macro';
import { Text, View } from 'react-native';

interface Props {
    readonly ratio: number;
}

export const ThemeEditorContrastBadge = ({ ratio }: Props) => {
    const ratioLabel = ratio.toFixed(1);

    return (
        <View className="rounded-full border border-warning-corner bg-warning-background px-md py-xxs">
            <Text className="text-xs font-semibold text-warning-foreground">
                <Trans>Below AA {ratioLabel}:1</Trans>
            </Text>
        </View>
    );
};
