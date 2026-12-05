import { Trans, useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/footnote-max-font-size-multiplier.constant';
import { MAX_CHROME_FONT_SIZE_MULTIPLIER } from '../../constant/max-chrome-font-size-multiplier.constant';
import { cn } from '../../utils/cn.util';
import { HapticPressable } from '../haptic-pressable/haptic-pressable';
import { PillButton } from '../pill-button/pill-button';

import { DatabaseRestoreActionsSelector } from './database-restore-actions.selector';

interface Props {
    readonly isLoading: boolean;
    readonly onRetry: () => void;
    readonly onRestore: () => void;
    readonly onStartFresh: () => void;
}

export const DatabaseRestoreActions = ({ isLoading, onRetry, onRestore, onStartFresh }: Props) => {
    const { t } = useLingui();
    const accessibilityState = { disabled: isLoading };

    return (
        <View className="gap-y-md px-5xl pb-lg">
            <PillButton
                testID={DatabaseRestoreActionsSelector.TryAgainButton}
                label={t`Try again`}
                isDisabled={isLoading}
                onPress={onRetry}
            />
            <PillButton
                testID={DatabaseRestoreActionsSelector.RestoreButton}
                label={t`Restore from backup`}
                variant="secondary"
                isLoading={isLoading}
                onPress={onRestore}
            />
            <View>
                <HapticPressable
                    testID={DatabaseRestoreActionsSelector.StartFreshButton}
                    onPress={onStartFresh}
                    disabled={isLoading}
                    accessibilityRole="button"
                    accessibilityState={accessibilityState}
                    className={cn('min-h-[44px] items-center justify-center active:opacity-60', isLoading && 'opacity-40')}
                >
                    <Text
                        maxFontSizeMultiplier={MAX_CHROME_FONT_SIZE_MULTIPLIER}
                        className="text-primary text-center text-[17px] font-semibold"
                    >
                        <Trans>Start fresh</Trans>
                    </Text>
                </HapticPressable>
                <Text
                    maxFontSizeMultiplier={FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER}
                    className="text-secondary-foreground text-center text-[13px] leading-[18px]"
                >
                    <Trans>Opens a new, empty file. Your previous file is set aside on this phone.</Trans>
                </Text>
            </View>
        </View>
    );
};
