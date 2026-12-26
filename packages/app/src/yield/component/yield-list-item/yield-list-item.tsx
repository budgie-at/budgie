import { YieldListItemKindEnum } from '../../enum/yield-list-item-kind.enum';
import { YieldMonthHeader } from '../yield-month-header/yield-month-header';
import { YieldOlderPayoutsRow } from '../yield-older-payouts-row/yield-older-payouts-row';
import { YieldPayoutRow } from '../yield-payout-row/yield-payout-row';
import { YieldPositionRow } from '../yield-position-row/yield-position-row';
import { YieldSectionHeader } from '../yield-section-header/yield-section-header';
import { YieldShowMoreRow } from '../yield-show-more-row/yield-show-more-row';
import { YieldSkeletonRow } from '../yield-skeleton-row/yield-skeleton-row';
import { YieldTruncatedPayoutsRow } from '../yield-truncated-payouts-row/yield-truncated-payouts-row';

import type { YieldListItemType } from '../../type/yield-list-item.type';

interface Props {
    readonly item: YieldListItemType;
    readonly onExpand: () => void;
}

export const YieldListItem = ({ item, onExpand }: Props) => {
    switch (item.kind) {
        case YieldListItemKindEnum.SECTION:
            return <YieldSectionHeader section={item.section} hasTax={item.hasTax} />;
        case YieldListItemKindEnum.MONTH:
            return <YieldMonthHeader month={item.month} total={item.total} />;
        case YieldListItemKindEnum.POSITION:
            return <YieldPositionRow position={item.position} rangeCaption={item.rangeCaption} rowPosition={item.rowPosition} />;
        case YieldListItemKindEnum.PAYOUT:
            return (
                <YieldPayoutRow
                    transaction={item.transaction}
                    tax={item.tax}
                    siblings={item.siblings}
                    isUnassigned={item.isUnassigned}
                    dateFormat={item.dateFormat}
                    rowPosition={item.position}
                />
            );
        case YieldListItemKindEnum.MORE:
            return <YieldShowMoreRow count={item.count} position={item.position} onPress={onExpand} />;
        case YieldListItemKindEnum.OLDER:
            return <YieldOlderPayoutsRow />;
        case YieldListItemKindEnum.TRUNCATED:
            return <YieldTruncatedPayoutsRow count={item.count} />;
        case YieldListItemKindEnum.SKELETON:
        default:
            return <YieldSkeletonRow rowPosition={item.position} />;
    }
};
