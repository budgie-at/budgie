import { ExternalSourceEnum, UserIconNameEnum } from '@budgie/contracts';
import { Trans, useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { Icon } from '../../../@generic/component/icon/icon';
import { INTRO_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/intro-max-font-size-multiplier.constant';
import { PasteTokenButton } from '../paste-token-button/paste-token-button';
import { SyncCredentialRow } from '../sync-credential-row/sync-credential-row';
import { SyncCredentialsStepHeader } from '../sync-credentials-step-header/sync-credentials-step-header';

import { TokenInputStepSelector } from './token-input-step.selector';

interface Props {
    readonly token: string;
    readonly error: string | null;
    readonly isRejected: boolean;
    readonly onTokenChange: (token: string) => void;
}

const CONTINUOUS_CORNERS = { borderCurve: 'continuous' } as const;

export const TokenInputStep = ({ token, error, isRejected, onTokenChange }: Props) => {
    const { t } = useLingui();

    return (
        <>
            <SyncCredentialsStepHeader provider={ExternalSourceEnum.MONOBANK} />

            <View>
                {isDefined(error) ? (
                    <View
                        className="flex-row items-start gap-x-sm px-3xl pb-md"
                        accessibilityLiveRegion="polite"
                        testID={TokenInputStepSelector.Status}
                    >
                        <Icon icon={UserIconNameEnum.CircleAlert} size={14} className="mt-[2px] text-destructive-foreground" />
                        <Text
                            maxFontSizeMultiplier={INTRO_MAX_FONT_SIZE_MULTIPLIER}
                            className="flex-1 text-[13px] leading-[18px] text-destructive-foreground"
                        >
                            {error}
                        </Text>
                    </View>
                ) : null}
                <View>
                    <GroupedListSection>
                        <SyncCredentialRow
                            icon={UserIconNameEnum.KeyRound}
                            title={t`API token`}
                            value={token}
                            onChangeText={onTokenChange}
                            placeholder={t`Enter your Monobank API token`}
                            secureTextEntry
                            right={<PasteTokenButton onPaste={onTokenChange} />}
                            testID={TokenInputStepSelector.Input}
                        />
                    </GroupedListSection>
                    {isRejected ? (
                        <View
                            pointerEvents="none"
                            className="absolute inset-0 rounded-3xl border-[1.5px] border-destructive-foreground"
                            style={CONTINUOUS_CORNERS}
                        />
                    ) : null}
                </View>
                {isRejected ? (
                    <Text
                        maxFontSizeMultiplier={INTRO_MAX_FONT_SIZE_MULTIPLIER}
                        className="px-3xl pt-md text-[13px] leading-[18px] text-secondary-foreground"
                    >
                        <Trans>Edit the token to try again.</Trans>
                    </Text>
                ) : null}
            </View>
        </>
    );
};
