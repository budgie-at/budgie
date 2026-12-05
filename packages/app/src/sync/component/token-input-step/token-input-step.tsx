import { ExternalSourceEnum, UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { Icon } from '../../../@generic/component/icon/icon';
import { cn } from '../../../@generic/utils/cn.util';
import { isLikelyMonoToken } from '../../type-guard/is-likely-mono-token.type-guard';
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

    const hasToken = isNotEmptyString(token.trim());
    const isTokenLikely = isLikelyMonoToken(token);
    const hasError = isDefined(error);
    const tokenCheckIcon = isTokenLikely && !hasError ? UserIconNameEnum.CircleCheck : UserIconNameEnum.CircleAlert;
    const tokenCheckClassName = cn(
        isTokenLikely ? 'text-positive-foreground' : 'text-secondary-foreground',
        hasError && 'text-destructive-foreground'
    );
    const tokenCheckLabel = isTokenLikely ? t`Looks right` : t`This doesn't look like a Monobank token yet`;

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

                {hasToken ? (
                    <View
                        className="flex-row items-start gap-x-sm px-3xl pt-md"
                        accessibilityLiveRegion="polite"
                        testID={TokenInputStepSelector.Status}
                    >
                        <Icon icon={tokenCheckIcon} size={14} className={cn('mt-[2px]', tokenCheckClassName)} />
                        <Text className={cn('flex-1 text-[13px] leading-[18px]', tokenCheckClassName)}>{error ?? tokenCheckLabel}</Text>
                    </View>
                ) : null}
            </View>
        </>
    );
};
