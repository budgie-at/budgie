import { msg } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { YIELD_ROW_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/yield-row-max-font-size-multiplier.constant';
import { YieldListSectionEnum } from '../../enum/yield-list-section.enum';
import { PassiveIncomeSelector } from '../../selector/passive-income.selector';

import type { MessageDescriptor } from '@lingui/core';

interface Props {
    readonly section: YieldListSectionEnum;
    readonly hasTax: boolean;
}

const SECTION_TITLE: Readonly<Record<YieldListSectionEnum, MessageDescriptor>> = {
    [YieldListSectionEnum.ACTIVE]: msg`Income by holding`,
    [YieldListSectionEnum.CLOSED]: msg`Closed`,
    [YieldListSectionEnum.UNASSIGNED]: msg`Not linked to a holding`,
    [YieldListSectionEnum.PAYOUTS]: msg`Payouts`
};

export const YieldSectionHeader = ({ section, hasTax }: Props) => {
    const { t } = useLingui();

    return (
        <View className="gap-y-xxs px-3xl pt-[24px] pb-[8px]" testID={PassiveIncomeSelector.Section(section)}>
            <Text
                accessibilityRole="header"
                className="text-[17px] font-semibold text-primary"
                maxFontSizeMultiplier={YIELD_ROW_MAX_FONT_SIZE_MULTIPLIER}
            >
                {t(SECTION_TITLE[section])}
                {section === YieldListSectionEnum.PAYOUTS && hasTax ? (
                    <Text
                        className="text-[13px] font-normal text-secondary-foreground"
                        maxFontSizeMultiplier={YIELD_ROW_MAX_FONT_SIZE_MULTIPLIER}
                    >
                        {' · '}
                        <Trans>before tax</Trans>
                    </Text>
                ) : null}
            </Text>
            {section === YieldListSectionEnum.UNASSIGNED ? (
                <Text
                    className="text-[13px] leading-[18px] text-secondary-foreground"
                    maxFontSizeMultiplier={YIELD_ROW_MAX_FONT_SIZE_MULTIPLIER}
                >
                    <Trans>Payouts we couldn’t match to a deposit or exchange asset</Trans>
                </Text>
            ) : null}
        </View>
    );
};
