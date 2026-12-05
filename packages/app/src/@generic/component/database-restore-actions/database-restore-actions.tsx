import { Trans, useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/footnote-max-font-size-multiplier.constant';
import { Button } from '../button/button';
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
                <Button
                    variant="ghost"
                    content={t`Start fresh`}
                    disabled={isLoading}
                    onPress={onStartFresh}
                    testID={DatabaseRestoreActionsSelector.StartFreshButton}
                />
                <Text
                    maxFontSizeMultiplier={FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER}
                    className="text-secondary-foreground text-center text-[13px] leading-[18px]"
                >
                    <Trans>Your current data is set aside on this phone, never deleted.</Trans>
                </Text>
            </View>
        </View>
    );
};
