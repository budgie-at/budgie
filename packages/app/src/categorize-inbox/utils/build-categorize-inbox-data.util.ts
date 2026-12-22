import { CategorizeInboxSectionEnum } from '@budgie/categorization';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { isCategorizeInboxCluster } from '../type-guard/is-categorize-inbox-cluster.type-guard';

import { getCategorizeInboxCardGroup } from './get-categorize-inbox-card-group.util';
import { getCategorizeInboxRowPosition } from './get-categorize-inbox-row-position.util';

import type { CategorizeInboxOneOffsLinkItemInterface } from '../interface/categorize-inbox-one-offs-link-item.interface';
import type { CategorizeInboxListItemType } from '@budgie/categorization';

const INLINE_ONE_OFF_LIMIT = 5;

export const buildCategorizeInboxData = (items: CategorizeInboxListItemType[], filterSection: CategorizeInboxSectionEnum | null) => {
    const isInFilter = (section: CategorizeInboxSectionEnum): boolean => !isDefined(filterSection) || section === filterSection;
    const hiddenOneOffs = items
        .filter(isCategorizeInboxCluster)
        .filter(cluster => cluster.section === CategorizeInboxSectionEnum.ONE_OFFS)
        .slice(INLINE_ONE_OFF_LIMIT);
    const hiddenOneOffKeys = new Set(hiddenOneOffs.map(cluster => cluster.key));
    const filteredData: (CategorizeInboxListItemType | CategorizeInboxOneOffsLinkItemInterface)[] = items.filter(
        item => isInFilter(item.section) && !hiddenOneOffKeys.has(item.key)
    );
    const firstOlderIndex = filteredData.findIndex(item => 'section' in item && item.section === CategorizeInboxSectionEnum.OLDER);
    filteredData.splice(
        firstOlderIndex === -1 ? filteredData.length : firstOlderIndex,
        0,
        ...(isNotEmptyArray(hiddenOneOffs) && isInFilter(CategorizeInboxSectionEnum.ONE_OFFS)
            ? [{ key: 'one-offs-link', oneOffs: hiddenOneOffs }]
            : [])
    );
    const isSameCard = (index: number, otherIndex: number): boolean => {
        const group = index >= 0 ? getCategorizeInboxCardGroup(filteredData.at(index)) : null;

        return isDefined(group) && group === getCategorizeInboxCardGroup(filteredData.at(otherIndex));
    };

    return filteredData.map((item, index) =>
        'rows' in item || 'oneOffs' in item
            ? { ...item, position: getCategorizeInboxRowPosition(isSameCard(index - 1, index), isSameCard(index, index + 1)) }
            : item
    );
};
