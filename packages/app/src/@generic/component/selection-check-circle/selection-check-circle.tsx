import { UserIconNameEnum } from '@budgie/contracts';
import { View } from 'react-native';

import { Icon } from '../icon/icon';

interface Props {
    readonly isSelected: boolean;
}

export const SelectionCheckCircle = ({ isSelected }: Props) =>
    isSelected ? (
        <View className="size-[24px] items-center justify-center rounded-full bg-primary">
            <Icon icon={UserIconNameEnum.Check} size={14} className="text-primary-reverse" />
        </View>
    ) : (
        <View className="size-[24px] rounded-full border-[1.5px] border-secondary-foreground" />
    );
