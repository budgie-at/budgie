import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { use, useState } from 'react';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { useSetting } from '../../settings/hook/use-setting.hook';
import { yieldPayoutsFamily } from '../constant/yield-payouts-family-atom.constant';
import { yieldSummaryFamily } from '../constant/yield-summary-family-atom.constant';
import { YieldScreenContext } from '../context/yield-screen.context';
import { YieldListItemKindEnum } from '../enum/yield-list-item-kind.enum';
import { buildYieldListItems } from '../utils/build-yield-list-items.util';
import { isYieldPayoutMode } from '../utils/is-yield-payout-mode.util';

import type { YieldListItemType } from '../type/yield-list-item.type';
import type { TransactionWithRelationsEntityInterface } from '@budgie/contracts';

const PAYOUT_LIMIT = 200;
const UNASSIGNED_PREVIEW = 3;

const SKELETON_ITEMS: readonly YieldListItemType[] = ['skeleton-1', 'skeleton-2', 'skeleton-3'].map(id => ({
    kind: YieldListItemKindEnum.SKELETON,
    id
}));

export const useYieldListItems = () => {
    const [isUnassignedExpanded, setIsUnassignedExpanded] = useState(false);
    const language = useSetting('language');
    const { screenKey, rangeCaption } = use(YieldScreenContext);
    const { key } = screenKey;
    const isPayoutMode = isYieldPayoutMode(key);
    const summary = AsyncResult.getOrElse(useLiveAtomValue(yieldSummaryFamily(key)), () => null);
    const payoutsResult = useLiveAtomValue(yieldPayoutsFamily([key, !isPayoutMode, language, PAYOUT_LIMIT]));
    const payouts = AsyncResult.getOrElse(payoutsResult, (): TransactionWithRelationsEntityInterface[] => []);

    const expandUnassigned = () => void setIsUnassignedExpanded(true);

    if (!isDefined(summary) || AsyncResult.isInitial(payoutsResult)) {
        return { items: SKELETON_ITEMS, expandUnassigned };
    }

    const items = buildYieldListItems(summary.positions, payouts, rangeCaption, key);
    const hiddenCount = isPayoutMode || isUnassignedExpanded ? 0 : Math.max(payouts.length - UNASSIGNED_PREVIEW, 0);
    const more: YieldListItemType = { kind: YieldListItemKindEnum.MORE, id: 'more-unassigned', count: hiddenCount };

    return { items: isPositiveNumber(hiddenCount) ? [...items.slice(0, -hiddenCount), more] : items, expandUnassigned };
};
