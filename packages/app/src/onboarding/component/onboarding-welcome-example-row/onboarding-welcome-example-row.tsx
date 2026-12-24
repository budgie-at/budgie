import { Text, View } from 'react-native';

import { isNotEmptyString } from '@rnw-community/shared';

import { CircleIcon } from '../../../@generic/component/circle-icon/circle-icon';
import { ColorPaletteVariant } from '../../../@generic/type/color-palette-variant.type';

import type { UserIconNameEnum } from '@budgie/contracts';

interface Props {
    readonly icon: UserIconNameEnum;
    readonly tone: ColorPaletteVariant;
    readonly title: string;
    readonly subtitle?: string;
    readonly amount: string;
}

export const OnboardingWelcomeExampleRow = ({ icon, tone, title, subtitle, amount }: Props) => (
    <View className="flex-row items-center gap-x-xl">
        <CircleIcon icon={icon} variant={tone} size={36} radius={18} iconSize={18} border={false} />
        <View className="flex-1 flex-row items-center justify-between flex-wrap gap-x-md">
            <View className="shrink">
                <Text className="text-primary text-[16px]">{title}</Text>
                {isNotEmptyString(subtitle) ? <Text className="text-secondary-foreground text-[13px]">{subtitle}</Text> : null}
            </View>
            <Text className="text-primary text-[16px] font-semibold tabular-nums">{amount}</Text>
        </View>
    </View>
);
