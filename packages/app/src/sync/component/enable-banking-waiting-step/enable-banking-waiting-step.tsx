import { Trans, useLingui } from '@lingui/react/macro';
import { ActivityIndicator, Text, View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { PillButton } from '../../../@generic/component/pill-button/pill-button';
import { CreateEnableBankingAccountSelector } from '../create-enable-banking-account/create-enable-banking-account.selector';

interface Props {
    readonly isBusy: boolean;
    readonly onChooseAnotherBank: () => void;
    readonly onRetry: (() => void) | null;
}

const CONTINUOUS_CORNERS = { borderCurve: 'continuous' } as const;

export const EnableBankingWaitingStep = ({ isBusy, onChooseAnotherBank, onRetry }: Props) => {
    const { t } = useLingui();

    return (
        <View className="gap-y-7xl pt-[96px]">
            <View className="items-center gap-y-3xl px-3xl">
                <ActivityIndicator size="large" colorClassName="accent-primary" />
                <Text className="text-secondary-foreground text-center text-[15px] leading-[20px]">
                    <Trans>Approve the connection at your bank. Budgie continues on its own when you come back.</Trans>
                </Text>
            </View>
            <View className="gap-y-lg">
                {isDefined(onRetry) ? (
                    <PillButton
                        label={t`Try again`}
                        onPress={onRetry}
                        isDisabled={isBusy}
                        testID={CreateEnableBankingAccountSelector.RetryButton}
                    />
                ) : null}
                <HapticPressable
                    onPress={onChooseAnotherBank}
                    disabled={isBusy}
                    accessibilityRole="button"
                    className="min-h-[50px] items-center justify-center rounded-3xl bg-surface-row px-3xl py-lg active:opacity-70"
                    style={CONTINUOUS_CORNERS}
                >
                    <Text className="text-primary text-[17px]">
                        <Trans>Choose another bank</Trans>
                    </Text>
                </HapticPressable>
            </View>
        </View>
    );
};
