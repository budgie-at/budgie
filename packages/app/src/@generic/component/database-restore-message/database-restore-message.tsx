import { UserIconNameEnum } from '@budgie/contracts';
import { Trans } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { INTRO_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/intro-max-font-size-multiplier.constant';
import { CircleIcon } from '../circle-icon/circle-icon';

interface Props {
    readonly error: string | null;
}

export const DatabaseRestoreMessage = ({ error }: Props) => (
    <View>
        <CircleIcon icon={UserIconNameEnum.DatabaseBackup} variant="destructive" size={56} iconSize={28} className="mb-3xl rounded-3xl" />
        <Text
            maxFontSizeMultiplier={INTRO_MAX_FONT_SIZE_MULTIPLIER}
            className="text-primary text-(length:--text-4xl) font-semibold tracking-tight"
        >
            <Trans>Budgie could not open your data</Trans>
        </Text>
        <Text maxFontSizeMultiplier={INTRO_MAX_FONT_SIZE_MULTIPLIER} className="text-secondary-foreground mt-md text-[15px] leading-[21px]">
            <Trans>Your data is still on this phone. Try again, or restore a backup you exported, using its PIN.</Trans>
        </Text>
        {isDefined(error) ? (
            <Text
                maxFontSizeMultiplier={INTRO_MAX_FONT_SIZE_MULTIPLIER}
                className="text-destructive-foreground mt-md text-[15px] leading-[21px]"
                accessibilityLiveRegion="polite"
            >
                {error}
            </Text>
        ) : null}
    </View>
);
