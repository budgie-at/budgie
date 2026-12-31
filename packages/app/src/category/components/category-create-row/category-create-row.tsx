import { useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { GroupedListItem } from '../../../@generic/component/grouped-list-item/grouped-list-item';
import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { CategorySelectorModalSelector } from '../../../app/category-selector-modal.selector';

interface Props {
    readonly onPress: () => void;
}

export const CategoryCreateRow = ({ onPress }: Props) => {
    const { t } = useLingui();
    const title = <Text className="text-[17px] text-primary" maxFontSizeMultiplier={1.35}>{t`Create category`}</Text>;

    return (
        <View className="pb-3xl">
            <GroupedListItem isFirst isLast>
                <GroupedListRow title={title} onPress={onPress} testID={CategorySelectorModalSelector.CreateButton} />
            </GroupedListItem>
        </View>
    );
};
