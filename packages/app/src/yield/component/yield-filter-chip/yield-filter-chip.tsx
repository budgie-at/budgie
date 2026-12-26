import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { Pressable, Text, View } from 'react-native';

import { isNotEmptyString } from '@rnw-community/shared';

import { Icon } from '../../../@generic/component/icon/icon';

import type { ReactNode } from 'react';

interface Props {
    readonly label: string;
    readonly onPress: () => void;
    readonly testID?: string;
    readonly labelTestID?: string;
    readonly leading?: ReactNode;
}

const continuousBorder = { borderCurve: 'continuous' as const };

export const YieldFilterChip = ({ label, onPress, testID, labelTestID, leading = null }: Props) => {
    const { t } = useLingui();
    const accessibilityLabel = isNotEmptyString(label) ? t`Remove ${label} filter` : t`Remove filter`;

    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel}
            onPress={onPress}
            className="min-h-[44px] min-w-[44px] max-w-full shrink justify-center"
            testID={testID}
        >
            <View
                className="min-h-[36px] shrink flex-row items-center gap-x-xs rounded-full border border-secondary-corner bg-secondary-background px-md py-xs"
                style={continuousBorder}
            >
                {leading}
                <Text
                    testID={labelTestID}
                    numberOfLines={1}
                    className="shrink text-sm font-semibold text-primary"
                    maxFontSizeMultiplier={1.5}
                >
                    {label}
                </Text>
                <Icon icon={UserIconNameEnum.X} size={16} className="text-secondary-foreground" />
            </View>
        </Pressable>
    );
};
