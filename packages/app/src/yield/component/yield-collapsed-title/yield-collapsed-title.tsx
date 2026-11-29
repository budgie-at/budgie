import { useLingui } from '@lingui/react/macro';
import { Text } from 'react-native';

import { isNotEmptyString } from '@rnw-community/shared';

import { CHROME_TITLE_TEXT_PROPS } from '../../../@generic/constant/chrome-title-text-props.constant';
import { useYieldScopeTitle } from '../../hook/use-yield-scope-title.hook';

export const YieldCollapsedTitle = () => {
    const { t } = useLingui();
    const scopeTitle = useYieldScopeTitle();

    const title = isNotEmptyString(scopeTitle) ? scopeTitle : t`Passive income`;

    return (
        <Text className="text-center text-lg font-semibold text-primary" {...CHROME_TITLE_TEXT_PROPS}>
            {title}
        </Text>
    );
};
