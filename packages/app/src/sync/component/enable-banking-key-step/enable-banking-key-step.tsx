import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { Linking, Text } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { Icon } from '../../../@generic/component/icon/icon';
import { SettingsRow } from '../../../settings/components/settings-row/settings-row';
import { SyncCredentialRow } from '../sync-credential-row/sync-credential-row';

import { EnableBankingKeyStepSelector } from './enable-banking-key-step.selector';

interface Props {
    readonly applicationId: string;
    readonly isKeyPicked: boolean;
    readonly error: string | null;
    readonly onApplicationIdChange: (applicationId: string) => void;
    readonly onPickKey: () => void;
}

const TERMS_URL = 'https://enablebanking.com/terms';

export const EnableBankingKeyStep = ({ applicationId, isKeyPicked, error, onApplicationIdChange, onPickKey }: Props) => {
    const { t } = useLingui();

    const pickedMark = isKeyPicked ? <Icon icon={UserIconNameEnum.Check} size={20} className="text-primary" /> : null;
    const keyTitle = isKeyPicked ? t`Key file loaded` : t`Choose key file`;
    const keySubtitle = isKeyPicked ? t`Tap to choose another` : t`The .pem file you saved`;
    const handleOpenTerms = () => void Linking.openURL(TERMS_URL);
    const keyFooter = isDefined(error) ? (
        <Text
            className="text-destructive-foreground px-3xl pt-md pb-md text-[13px] leading-[18px]"
            maxFontSizeMultiplier={1.5}
            testID={EnableBankingKeyStepSelector.Error}
        >
            {error}
        </Text>
    ) : (
        t`Your key stays in this phone's secure storage.`
    );

    return (
        <>
            <GroupedListSection footer={keyFooter}>
                <SettingsRow
                    icon={UserIconNameEnum.FileKey}
                    variant="secondary"
                    title={keyTitle}
                    subtitle={keySubtitle}
                    right={pickedMark}
                    onPress={onPickKey}
                    testID={EnableBankingKeyStepSelector.ChooseKeyFile}
                />
                <SyncCredentialRow
                    icon={UserIconNameEnum.Hash}
                    title={t`Application ID`}
                    value={applicationId}
                    onChangeText={onApplicationIdChange}
                    placeholder={t`Filled in from the key file name`}
                />
            </GroupedListSection>

            <GroupedListSection
                footer={t`Personal accounts only. Enable Banking's Terms allow this for private individuals using their own accounts. By connecting you accept them.`}
            >
                <GroupedListRow
                    title={<Text className="text-primary text-[17px]">{t`Read the Enable Banking Terms`}</Text>}
                    onPress={handleOpenTerms}
                    testID={EnableBankingKeyStepSelector.Terms}
                />
            </GroupedListSection>
        </>
    );
};
