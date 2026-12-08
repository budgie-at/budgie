import { UserIconNameEnum } from '@budgie/contracts';
import { Trans } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { Icon } from '../../../@generic/component/icon/icon';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';

export const NetWorthLinkLabel = () => (
    <View className="min-h-[28px] shrink flex-row items-center gap-x-xs">
        <Text
            maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
            numberOfLines={1}
            className="shrink text-[15px] font-medium text-secondary-foreground"
        >
            <Trans>Net worth</Trans>
        </Text>
        <Icon icon={UserIconNameEnum.ChevronRight} size={14} className="text-secondary-foreground" />
    </View>
);
