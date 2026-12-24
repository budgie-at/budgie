import { Text } from 'react-native';

import { GroupedListIcon } from '../../../@generic/component/grouped-list-icon/grouped-list-icon';
import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { GROUPED_LIST_SUBTITLE_CLASSNAME } from '../../../@generic/constant/grouped-list-subtitle-class-name.constant';
import { GROUPED_LIST_TITLE_CLASS_NAME } from '../../../@generic/constant/grouped-list-title-class-name.constant';
import { ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/row-primary-max-font-size-multiplier.constant';
import { cn } from '../../../@generic/utils/cn.util';

import type { UserIconType } from '@budgie/contracts';

interface Props {
    readonly testID: string;
    readonly icon: UserIconType;
    readonly title: string;
    readonly subtitle: string;
    readonly onPress: () => void;
}

export const OnboardingImportRow = ({ testID, icon, title, subtitle, onPress }: Props) => (
    <GroupedListRow
        testID={testID}
        left={<GroupedListIcon icon={icon} iconClassName="text-secondary-foreground" />}
        title={
            <Text
                maxFontSizeMultiplier={ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER}
                className={cn('text-primary', GROUPED_LIST_TITLE_CLASS_NAME)}
            >
                {title}
            </Text>
        }
        subtitle={
            <Text
                maxFontSizeMultiplier={ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER}
                className={cn('text-secondary-foreground', GROUPED_LIST_SUBTITLE_CLASSNAME)}
            >
                {subtitle}
            </Text>
        }
        onPress={onPress}
    />
);
