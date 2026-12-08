import { UserIconNameEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { Trans, useLingui } from '@lingui/react/macro';
import { useIsFocused } from 'expo-router';
import { Text, View } from 'react-native';

import { CollapsibleHeaderBackdrop } from '@rnw-community/react-native-screen-chrome';

import { CollapsibleChromeHeader } from '../../../@generic/component/collapsible-chrome-header/collapsible-chrome-header';
import { HeroFigure } from '../../../@generic/component/hero-figure/hero-figure';
import { Icon } from '../../../@generic/component/icon/icon';
import { LoadingContent } from '../../../@generic/component/loading-content/loading-content';
import { ProtectedText } from '../../../@generic/component/protected-text/protected-text';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { useIsAmountProtected } from '../../../@generic/hook/use-is-amount-protected.hook';
import { toTrueMinus } from '../../../@generic/utils/to-true-minus.util';
import { HomePageSelector } from '../../../app/(tabs)/home-page.selector';
import { SecurityLockButton } from '../../../auth/components/security-lock-button/security-lock-button';
import { useDisplayFormatDigits } from '../../../i18n/hook/use-display-format-digits.hook';
import { RunwayPill } from '../../../runway/component/runway-pill/runway-pill';
import { defaultInstrumentAtom } from '../../../settings/constants/settings-atoms.constant';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { NetWorthWealthButton } from '../net-worth-wealth-button/net-worth-wealth-button';

interface Props {
    readonly netWorth: number;
    readonly isLoading: boolean;
}

export const NetWorthCollapsibleHeader = (props: Props) => {
    const { netWorth, isLoading } = props;
    const { t } = useLingui();
    const isFocused = useIsFocused();
    const isAmountProtected = useIsAmountProtected();

    const defaultInstrument = useAtomValue(defaultInstrumentAtom);
    const isRunwayPillEnabled = useSetting('isRunwayPillEnabled');
    const formatDigits = useDisplayFormatDigits();

    const valueLabel = toTrueMinus(formatDigits(netWorth, defaultInstrument.symbol));
    const formattedNetWorthValue = formatDigits(netWorth);
    const loadingIndicatorProps = isFocused ? {} : { loadingIndicator: null };
    const accessibilityLabel = isAmountProtected ? t`Net worth` : t`Net worth, ${valueLabel}`;

    const expandedContent = (
        <View className="flex-1 justify-end gap-y-sm pt-sm pr-[12px] pb-lg pl-[16px]" pointerEvents="box-none">
            <View className="flex-row items-start justify-between gap-x-md" pointerEvents="box-none">
                <NetWorthWealthButton
                    accessibilityLabel={accessibilityLabel}
                    testID={HomePageSelector.NetWorthButton}
                    className="shrink gap-y-sm"
                >
                    <View className="min-h-[28px] flex-row items-center gap-x-xs">
                        <Text
                            maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
                            className="text-[15px] font-medium text-secondary-foreground"
                        >
                            <Trans>Net worth</Trans>
                        </Text>
                        <Icon icon={UserIconNameEnum.ChevronRight} size={14} className="text-secondary-foreground" />
                    </View>

                    <LoadingContent isLoading={isLoading} {...loadingIndicatorProps}>
                        <View collapsable={false} testID={HomePageSelector.NetWorthValue(formattedNetWorthValue)}>
                            <HeroFigure amount={netWorth} currencySymbol={defaultInstrument.symbol} variant="primary" />
                        </View>
                    </LoadingContent>
                </NetWorthWealthButton>

                <SecurityLockButton />
            </View>

            {isRunwayPillEnabled ? (
                <LoadingContent isLoading={isLoading} loadingIndicator={null} className="flex-row">
                    <RunwayPill />
                </LoadingContent>
            ) : null}
        </View>
    );

    const collapsedContent = (
        <NetWorthWealthButton
            accessibilityLabel={accessibilityLabel}
            testID={HomePageSelector.NetWorthCollapsedButton}
            className="self-stretch flex-row items-center justify-between gap-x-md pr-[12px] pl-[16px]"
        >
            <View className="shrink flex-row items-center gap-x-xs">
                <Text
                    maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
                    numberOfLines={1}
                    className="shrink text-[15px] font-medium text-secondary-foreground"
                >
                    <Trans>Net worth</Trans>
                </Text>
                <Icon icon={UserIconNameEnum.ChevronRight} size={14} className="text-secondary-foreground" />
            </View>
            {isRunwayPillEnabled ? <RunwayPill /> : null}
            <ProtectedText
                maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
                numberOfLines={1}
                className="text-[17px] font-semibold tracking-tight tabular-nums text-primary"
                testID={HomePageSelector.NetWorthValueCollapsed(formattedNetWorthValue)}
            >
                {valueLabel}
            </ProtectedText>
        </NetWorthWealthButton>
    );

    return (
        <>
            <CollapsibleHeaderBackdrop />
            <CollapsibleChromeHeader
                testID={HomePageSelector.TotalBalance}
                expandedTitle={expandedContent}
                expandedTitlePointerEvents="box-none"
                collapsedTitle={collapsedContent}
                collapsedTitlePointerEvents="box-none"
            />
        </>
    );
};
