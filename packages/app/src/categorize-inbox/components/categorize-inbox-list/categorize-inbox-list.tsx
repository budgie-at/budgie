import { CategorizeInboxSectionEnum } from '@budgie/categorization';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useBottomChromeInset } from '@rnw-community/react-native-screen-chrome';

import { CollapsibleChromeLegendList } from '../../../@generic/component/collapsible-chrome-legend-list/collapsible-chrome-legend-list';
import { LEGEND_LIST_STYLE } from '../../../@generic/constant/legend-list.constant';
import { buildCategorizeInboxData } from '../../utils/build-categorize-inbox-data.util';
import { CategorizeInboxGroupRow } from '../categorize-inbox-group-row/categorize-inbox-group-row';
import { CategorizeInboxHero } from '../categorize-inbox-hero/categorize-inbox-hero';
import { CategorizeInboxOneOffsLink } from '../categorize-inbox-one-offs-link/categorize-inbox-one-offs-link';
import { CategorizeInboxPrefixHeader } from '../categorize-inbox-prefix-header/categorize-inbox-prefix-header';
import { CategorizeInboxSectionHeader } from '../categorize-inbox-section-header/categorize-inbox-section-header';

import type { CategorizeInboxListItemType } from '@budgie/categorization';
import type { LegendListRenderItemProps } from '@legendapp/list/react-native';

interface Props {
    readonly items: CategorizeInboxListItemType[];
    readonly filterSection: CategorizeInboxSectionEnum | null;
    readonly onSectionPress: (section: CategorizeInboxSectionEnum | null) => void;
}

const LIST_BOTTOM_CLEARANCE = 24;

export const CategorizeInboxList = ({ items, filterSection, onSectionPress }: Props) => {
    const { chromeHeight } = useBottomChromeInset();
    const { bottom } = useSafeAreaInsets();
    const data = buildCategorizeInboxData(items, filterSection);

    const keyExtractor = (item: (typeof data)[number]): string => item.key;
    const getItemType = (item: (typeof data)[number]): string => {
        if ('oneOffs' in item) {
            return 'one-offs-link';
        }

        if ('prefix' in item) {
            return 'prefix-header';
        }

        return 'rows' in item ? 'group' : 'header';
    };

    const renderItem = ({ item }: LegendListRenderItemProps<(typeof data)[number]>) => {
        if ('oneOffs' in item) {
            return <CategorizeInboxOneOffsLink oneOffs={item.oneOffs} position={item.position} />;
        }

        if ('prefix' in item) {
            return <CategorizeInboxPrefixHeader prefix={item.prefix} rowCount={item.count} />;
        }

        if (!('rows' in item)) {
            return <CategorizeInboxSectionHeader section={item.section} rowCount={item.count} />;
        }

        return <CategorizeInboxGroupRow cluster={item} position={item.position} />;
    };

    const handleSectionPress = (section: CategorizeInboxSectionEnum): void =>
        void onSectionPress(section === filterSection ? null : section);

    const contentContainerStyle = { paddingBottom: Math.max(chromeHeight, bottom) + LIST_BOTTOM_CLEARANCE };

    return (
        <CollapsibleChromeLegendList
            style={LEGEND_LIST_STYLE}
            data={data}
            keyExtractor={keyExtractor}
            renderItem={renderItem}
            estimatedItemSize={72}
            getItemType={getItemType}
            drawDistance={600}
            recycleItems
            contentContainerStyle={contentContainerStyle}
            ListHeaderComponent={<CategorizeInboxHero activeSection={filterSection} onSectionPress={handleSectionPress} />}
        />
    );
};
