import { UserIconNameEnum, logAndContinue } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { Trans, useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { GroupedListIcon } from '../../../@generic/component/grouped-list-icon/grouped-list-icon';
import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { useOpenModal } from '../../../@generic/hook/use-open-modal/use-open-modal.hook';
import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { getLocalizedCurrencyName } from '../../../@generic/utils/get-localized-currency-name.util';
import { defaultInstrumentAtom } from '../../../settings/constants/settings-atoms.constant';
import { updateSettingsMutation } from '../../../settings/mutation/update-settings.mutation';

import { OnboardingCurrencyRowSelector } from './onboarding-currency-row.selector';

export const OnboardingCurrencyRow = () => {
    const { t, i18n } = useLingui();
    const defaultInstrument = useAtomValue(defaultInstrumentAtom);
    const openCurrencySelector = useOpenModal('/currency-selector');

    const handleChangePress = () => {
        openCurrencySelector({ selectedInstrumentId: defaultInstrument.id }, result => {
            if (isDefined(result)) {
                appRuntime.runFork(logAndContinue(updateSettingsMutation({ defaultInstrumentId: result })));
            }
        });
    };

    const currencyName = getLocalizedCurrencyName(i18n.locale, defaultInstrument);
    const regionSubtitle = t`${currencyName} · from your region`;

    return (
        <View testID={OnboardingCurrencyRowSelector.Root}>
            <GroupedListSection>
                <GroupedListRow
                    testID={OnboardingCurrencyRowSelector.ChangeButton}
                    left={<GroupedListIcon icon={UserIconNameEnum.Coins} />}
                    title={
                        <Text maxFontSizeMultiplier={2} className="text-primary text-[17px]">
                            <Trans>Main currency</Trans>
                        </Text>
                    }
                    subtitle={
                        <Text maxFontSizeMultiplier={2} className="text-secondary-foreground text-[13px] leading-[18px]">
                            {regionSubtitle}
                        </Text>
                    }
                    onPress={handleChangePress}
                />
            </GroupedListSection>
        </View>
    );
};
