import { UserIconNameEnum, logAndContinue } from '@budgie/contracts';
import { Trans, useLingui } from '@lingui/react/macro';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { Text, View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { GroupedListIcon } from '../../../@generic/component/grouped-list-icon/grouped-list-icon';
import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/row-primary-max-font-size-multiplier.constant';
import { useLiveAtomValue } from '../../../@generic/hook/use-live-atom-value.hook';
import { useOpenModal } from '../../../@generic/hook/use-open-modal/use-open-modal.hook';
import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { defaultInstrumentResultAtom } from '../../../settings/constants/settings-atoms.constant';
import { updateSettingsMutation } from '../../../settings/mutation/update-settings.mutation';

import { OnboardingCurrencyRowSelector } from './onboarding-currency-row.selector';

export const OnboardingCurrencyRow = () => {
    const { t } = useLingui();
    const defaultInstrument = AsyncResult.getOrElse(useLiveAtomValue(defaultInstrumentResultAtom), () => null);
    const openCurrencySelector = useOpenModal('/currency-selector');

    const handleChangePress = () => {
        openCurrencySelector({ ...(isDefined(defaultInstrument) && { selectedInstrumentId: defaultInstrument.id }) }, result => {
            if (isDefined(result)) {
                appRuntime.runFork(logAndContinue(updateSettingsMutation({ defaultInstrumentId: result })));
            }
        });
    };

    const hasDistinctSymbol = isDefined(defaultInstrument) && defaultInstrument.symbol !== defaultInstrument.code;
    const currency = hasDistinctSymbol ? `${defaultInstrument.symbol} · ${defaultInstrument.code}` : defaultInstrument?.code;
    const regionSubtitle = isDefined(currency) ? t`${currency} · from your region` : '';

    return (
        <View testID={OnboardingCurrencyRowSelector.Root}>
            <GroupedListSection>
                <GroupedListRow
                    testID={OnboardingCurrencyRowSelector.ChangeButton}
                    left={<GroupedListIcon icon={UserIconNameEnum.Coins} />}
                    title={
                        <Text maxFontSizeMultiplier={ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER} className="text-primary text-[17px]">
                            <Trans>Main currency</Trans>
                        </Text>
                    }
                    subtitle={
                        <Text
                            maxFontSizeMultiplier={ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER}
                            className="text-secondary-foreground text-[13px] leading-[18px]"
                        >
                            {regionSubtitle}
                        </Text>
                    }
                    onPress={handleChangePress}
                />
            </GroupedListSection>
        </View>
    );
};
