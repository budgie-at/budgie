import { Text, View } from 'react-native';

import { Icon } from '../../../@generic/component/icon/icon';
import { TestIDPartEnum } from '../../../@generic/enum/test-id-part.enum';
import { testID as testIDProps } from '../../../@generic/utils/test-id.util';
import { CREATE_MENU_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/create-menu-max-font-size-multiplier.constant';
import { CREATE_MENU_MIN_FONT_SCALE } from '../../constant/create-menu-min-font-scale.constant';

import type { UserIconNameEnum } from '@budgie/contracts';
import type { ReactNode } from 'react';

interface Props {
    readonly icon: UserIconNameEnum;
    readonly label: string;
    readonly testID?: string;
    readonly children?: ReactNode;
}

const ICON_SIZE = 18;

export const CreateMenuTileContent = ({ icon, label, testID, children }: Props) => (
    <View className="min-h-[52px] grow flex-row items-center gap-[10px] rounded-5xl border border-transparent bg-grouped-surface-row dark:border-secondary-corner px-[12px] py-xs">
        <View className="size-[32px] items-center justify-center rounded-full bg-surface-disc">
            <Icon className="text-primary" icon={icon} size={ICON_SIZE} />
        </View>
        <Text
            className="flex-1 text-[15px] font-semibold leading-tight text-primary"
            maxFontSizeMultiplier={CREATE_MENU_MAX_FONT_SIZE_MULTIPLIER}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={CREATE_MENU_MIN_FONT_SCALE}
            {...testIDProps(testID, TestIDPartEnum.LABEL)}
        >
            {label}
        </Text>
        {children}
    </View>
);
