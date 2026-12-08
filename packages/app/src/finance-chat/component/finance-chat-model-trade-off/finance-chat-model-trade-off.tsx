import { UserIconNameEnum } from '@budgie/contracts';
import { Text, View } from 'react-native';

import { Icon } from '../../../@generic/component/icon/icon';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';

interface Props {
    readonly text: string;
    readonly isDownside?: boolean;
}

export const FinanceChatModelTradeOff = ({ text, isDownside = false }: Props) => {
    const icon = isDownside ? UserIconNameEnum.Minus : UserIconNameEnum.Check;

    return (
        <View className="flex-row items-start gap-x-[8px]">
            <View className="h-[19px] justify-center">
                <Icon icon={icon} className="text-secondary-foreground" size={16} />
            </View>
            <Text className="text-secondary-foreground flex-1 text-[14px] leading-[19px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                {text}
            </Text>
        </View>
    );
};
