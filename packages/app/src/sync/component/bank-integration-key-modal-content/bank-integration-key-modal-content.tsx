import { UserIconNameEnum } from '@budgie/contracts';
import { MONOBANK_AUTH_URL } from '@budgie/sync';
import { Trans, useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import Toast from 'react-native-toast-message';

import { isNotEmptyString } from '@rnw-community/shared';

import { EntityFormSubmitButton } from '../../../@generic/component/entity-form-submit-button/entity-form-submit-button';
import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { Icon } from '../../../@generic/component/icon/icon';
import { ScrollableSheetCard } from '../../../@generic/component/scrollable-sheet-card/scrollable-sheet-card';
import { SheetTitleRow } from '../../../@generic/component/sheet-title-row/sheet-title-row';
import { MORPHING_SHEET_DESTINATION_HEIGHT_RATIO } from '../../../@generic/constant/morphing-sheet-height-ratio.constant';
import { useMorphingSheetDismiss } from '../../../@generic/context/morphing-sheet.context';
import { useSingleFlight } from '../../../@generic/hook/use-single-flight.hook';
import { toastOnFailure } from '../../../@generic/utils/toast-on-failure.util';
import { BankIntegrationKeyModalSelector } from '../../../app/bank-integration-key.selector';
import { useBankIntegrationAccountPreviewsQuery } from '../../query/use-bank-integration-account-previews.query';
import { withSyncProviderRegistryService } from '../../utils/with-sync-provider-registry-service.util';
import { BankIntegrationKeyField } from '../bank-integration-key-field/bank-integration-key-field';

interface Props {
    readonly integrationId: number;
}

export const BankIntegrationKeyModalContent = ({ integrationId }: Props) => {
    const { t } = useLingui();
    const dismiss = useMorphingSheetDismiss();
    const { isKeyRejected, refresh: refreshAccountPreviews } = useBankIntegrationAccountPreviewsQuery(integrationId);
    const [key, setKey] = useState('');
    const [errorMessage, setErrorMessage] = useState('');
    const { isLoading: isSaving, run } = useSingleFlight();

    const hasKey = isNotEmptyString(key.trim());
    const showError = (message: string) => Effect.sync(() => void setErrorMessage(message));
    const handleOpenKeyPage = () => void Linking.openURL(MONOBANK_AUTH_URL);
    const handleKeyChange = (value: string) => {
        setKey(value);
        setErrorMessage('');
    };
    const handleSave = () =>
        void run(
            withSyncProviderRegistryService(registry => registry.updateIntegrationToken(integrationId, key.trim())).pipe(
                Effect.tap(() =>
                    Effect.sync(() => {
                        dismiss();
                        refreshAccountPreviews();
                        Toast.show({ type: 'success', text1: t`Key updated` });
                    })
                ),
                Effect.catchTags({
                    SyncUnauthorizedError: () => showError(t`Monobank rejected this key. Check it and try again.`),
                    SyncTokenClientMismatchError: () => showError(t`This key is for a different Monobank client.`),
                    SyncTokenAlreadyConnectedError: () => showError(t`This key already syncs another of your Monobank sections.`),
                    SyncRateLimitedError: () => showError(t`Monobank limits how often keys can be checked. Try again in a minute.`)
                }),
                Effect.catch(() => showError(t`Could not update the key. Try again.`)),
                toastOnFailure(t`Could not update key`)
            )
        );

    return (
        <ScrollableSheetCard
            header={
                <View className="gap-y-[10px]">
                    <SheetTitleRow title={t`Monobank API key`} />
                    <Text className="text-center text-sm text-secondary-foreground">
                        <Trans>Paste the key from api.monobank.ua.</Trans>
                    </Text>
                </View>
            }
            ratio={MORPHING_SHEET_DESTINATION_HEIGHT_RATIO}
            contentClassName="px-3xl gap-y-[8px]"
            footer={
                <EntityFormSubmitButton
                    label={t`Save`}
                    isReady={hasKey}
                    isLoading={isSaving}
                    onPress={handleSave}
                    testID={BankIntegrationKeyModalSelector.SaveButton}
                />
            }
        >
            <BankIntegrationKeyField value={key} onChangeText={handleKeyChange} errorMessage={errorMessage} isKeyRejected={isKeyRejected} />
            <HapticPressable
                className="min-h-[44px] flex-row items-center gap-x-sm"
                onPress={handleOpenKeyPage}
                accessibilityRole="link"
                testID={BankIntegrationKeyModalSelector.GetNewKeyLink}
            >
                <Text className="text-[15px] light:text-cash-action dark:text-default-foreground">
                    <Trans>Get a new key</Trans>
                </Text>
                <Icon icon={UserIconNameEnum.ArrowUpRight} size={14} className="light:text-cash-action dark:text-default-foreground" />
            </HapticPressable>
        </ScrollableSheetCard>
    );
};
