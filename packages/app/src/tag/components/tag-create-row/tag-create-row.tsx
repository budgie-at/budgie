import { Trans } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { GroupedListItem } from '../../../@generic/component/grouped-list-item/grouped-list-item';
import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { TagsSelectorModalSelector } from '../../../app/tags-selector-modal.selector';

interface Props {
    readonly onPress: () => void;
}

export const TagCreateRow = ({ onPress }: Props) => {
    const title = (
        <Text className="text-[17px] text-primary" maxFontSizeMultiplier={1.35} numberOfLines={1} adjustsFontSizeToFit>
            <Trans>Create tag</Trans>
        </Text>
    );

    return (
        <View className="pb-3xl">
            <GroupedListItem isFirst isLast>
                <GroupedListRow title={title} onPress={onPress} testID={TagsSelectorModalSelector.CreateButton} />
            </GroupedListItem>
        </View>
    );
};
