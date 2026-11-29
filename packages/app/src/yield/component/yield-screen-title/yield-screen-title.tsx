import { useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { isNotEmptyString } from '@rnw-community/shared';

import { CHROME_TITLE_TEXT_PROPS } from '../../../@generic/constant/chrome-title-text-props.constant';
import { useYieldScopeTitle } from '../../hook/use-yield-scope-title.hook';
import { PassiveIncomeSelector } from '../../selector/passive-income.selector';

export const YieldScreenTitle = () => {
    const { t } = useLingui();
    const scopeTitle = useYieldScopeTitle();

    const isScoped = isNotEmptyString(scopeTitle);
    const title = isScoped ? scopeTitle : t`Passive income`;
    const subtitle = isScoped ? t`Passive income` : t`All holdings`;

    return (
        <View className="gap-y-xs">
            <Text testID={PassiveIncomeSelector.Title} className="text-3xl font-semibold text-primary" {...CHROME_TITLE_TEXT_PROPS}>
                {title}
            </Text>
            <Text testID={PassiveIncomeSelector.Subtitle} className="h-[20px] text-xs text-secondary-foreground" numberOfLines={1}>
                {subtitle}
            </Text>
        </View>
    );
};
