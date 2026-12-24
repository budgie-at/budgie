import { useState } from 'react';

import { collapseYieldUnassignedItems } from '../utils/collapse-yield-unassigned-items.util';

import { useYieldListItems } from './use-yield-list-items.hook';

export const useYieldCollapsedListItems = () => {
    const [isUnassignedExpanded, setIsUnassignedExpanded] = useState(false);
    const items = useYieldListItems();

    return {
        items: collapseYieldUnassignedItems(items, isUnassignedExpanded),
        expandUnassigned: () => void setIsUnassignedExpanded(true)
    };
};
