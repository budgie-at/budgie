import { UserIconNameEnum } from '@budgie/contracts';
import { Trans } from '@lingui/react/macro';
import { Text, View } from 'react-native';
import { ScopedVariables } from 'uniwind';

import { isDefined } from '@rnw-community/shared';

import { CircleIcon } from '../../../@generic/component/circle-icon/circle-icon';
import { toUniwindVariables } from '../../utils/to-uniwind-variables.util';

interface Props {
    readonly variables: Readonly<Record<string, string>>;
    readonly accessibilityLabel?: string;
    readonly testID?: string;
}

export const ThemePreview = ({ variables, accessibilityLabel, testID }: Props) => (
    <ScopedVariables variables={toUniwindVariables(variables)}>
        <View
            accessible={isDefined(accessibilityLabel)}
            accessibilityLabel={accessibilityLabel}
            className="flex-1 gap-sm overflow-hidden bg-grouped-surface p-md"
            pointerEvents="none"
            testID={testID}
        >
            <View className="gap-xxs rounded-2xl bg-sheet-surface p-md">
                <Text className="text-xxxs text-secondary-foreground">
                    <Trans>Balance</Trans>
                </Text>
                <Text className="text-xs font-semibold text-primary">$1,284</Text>
            </View>
            <View className="gap-sm rounded-2xl bg-sheet-surface p-md">
                <View className="flex-row items-center gap-x-sm">
                    <CircleIcon icon={UserIconNameEnum.ShoppingCart} variant="default" size={18} iconSize={10} radius={9} />
                    <Text className="flex-1 text-xxxs text-primary" numberOfLines={1}>
                        <Trans>Groceries</Trans>
                    </Text>
                    <Text className="text-xxxs text-destructive-foreground">-$42</Text>
                </View>
                <View className="flex-row items-center gap-x-sm">
                    <CircleIcon icon={UserIconNameEnum.Banknote} variant="positive" size={18} iconSize={10} radius={9} />
                    <Text className="flex-1 text-xxxs text-primary" numberOfLines={1}>
                        <Trans>Salary</Trans>
                    </Text>
                    <Text className="text-xxxs text-positive-foreground">+$2,100</Text>
                </View>
            </View>
            <View className="self-start rounded-full bg-default-action px-lg py-xxs">
                <Text className="text-xxxs font-semibold text-default-action-foreground">
                    <Trans>Save</Trans>
                </Text>
            </View>
        </View>
    </ScopedVariables>
);
