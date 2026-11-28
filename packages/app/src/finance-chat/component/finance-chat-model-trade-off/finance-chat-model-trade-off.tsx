import { UserIconNameEnum } from '@budgie/contracts';
import { Text, View } from 'react-native';

import { Icon } from '../../../@generic/component/icon/icon';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';

interface Props {
    readonly text: string;
}

export const FinanceChatModelTradeOff = ({ text }: Props) => (
    <View className="flex-row items-start gap-x-[8px]">
        <Icon icon={UserIconNameEnum.Check} className="text-secondary-foreground" size={16} />
        <Text className="text-secondary-foreground flex-1 text-[14px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
            {text}
        </Text>
    </View>
);
