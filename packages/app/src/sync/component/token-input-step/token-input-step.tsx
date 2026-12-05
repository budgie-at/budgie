import { ExternalSourceEnum, UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { Icon } from '../../../@generic/component/icon/icon';
import { PasteTokenButton } from '../paste-token-button/paste-token-button';
import { SyncCredentialRow } from '../sync-credential-row/sync-credential-row';
import { SyncCredentialsStepHeader } from '../sync-credentials-step-header/sync-credentials-step-header';

import { TokenInputStepSelector } from './token-input-step.selector';

interface Props {
    readonly token: string;
    readonly error: string | null;
    readonly onTokenChange: (token: string) => void;
}

export const TokenInputStep = ({ token, error, onTokenChange }: Props) => {
    const { t } = useLingui();

    return (
        <>
            <SyncCredentialsStepHeader provider={ExternalSourceEnum.MONOBANK} />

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

                {isDefined(error) ? (
                    <View
                        className="flex-row items-start gap-x-sm px-3xl pt-md"
                        accessibilityLiveRegion="polite"
                        testID={TokenInputStepSelector.Status}
                    >
                        <Icon icon={UserIconNameEnum.CircleAlert} size={14} className="mt-[2px] text-destructive-foreground" />
                        <Text className="flex-1 text-[13px] leading-[18px] text-destructive-foreground">{error}</Text>
                    </View>
                ) : null}
            </View>
        </>
    );
};
