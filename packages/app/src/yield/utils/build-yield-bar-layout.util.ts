import { YieldGroupEnum } from '@budgie/market';

import { isPositiveNumber } from '@rnw-community/shared';

import { YIELD_STACK_GROUPS } from '../constant/yield-stack-groups.constant';

import { getYieldBarCenterX } from './get-yield-bar-center-x.util';
import { getYieldSlotWidth } from './get-yield-slot-width.util';
import { getYieldZeroY } from './get-yield-zero-y.util';

import type { YieldBarLayoutInputInterface } from '../interface/yield-bar-layout-input.interface';
import type { YieldBarLayoutInterface } from '../interface/yield-bar-layout.interface';
import type { YieldBarRectInterface } from '../interface/yield-bar-rect.interface';

const BAR_WIDTH_SHARE = 0.6;
const BAR_RADIUS = 4;
const NARROW_BAR_RADIUS = 2;
const MIN_BAR_WIDTH = 6;
const SLOT_GUTTER = 1;
const MIN_SEGMENT_HEIGHT = 3;
const MIN_INNER_SEGMENT_HEIGHT = 2;
const MIN_TAX_HEIGHT = 3;
const SEGMENT_GAP = 2;
const NARROW_SEGMENT_GAP = 1;
const NARROW_BAR_WIDTH = 8;

const buildGroupRecord = (): Record<YieldGroupEnum, YieldBarRectInterface[]> => ({
    [YieldGroupEnum.STAKING_EARN]: [],
    [YieldGroupEnum.INTEREST]: [],
    [YieldGroupEnum.DIVIDENDS]: [],
    [YieldGroupEnum.DISTRIBUTIONS]: [],
    [YieldGroupEnum.TAX]: []
});

const mergeSmallSegments = (heights: readonly number[]) => {
    const topIndex = heights.findLastIndex(height => height > 0);
    let carried = 0;

    return heights.map((height, index) => {
        if (height <= 0) {
            return 0;
        }

        const total = height + carried;

        if (index < topIndex && total < MIN_INNER_SEGMENT_HEIGHT) {
            carried = total;

            return 0;
        }

        carried = 0;

        return total;
    });
};

const buildRadius = (height: number, isTop: boolean, maxRadius: number) => (isTop && height > 0 ? Math.min(maxRadius, height) : 0);

export const buildYieldBarLayout = ({
    buckets,
    visibleGroups,
    width,
    height,
    axis
}: YieldBarLayoutInputInterface): YieldBarLayoutInterface => {
    const slot = getYieldSlotWidth(width, buckets.length);
    const barWidth = Math.max(slot * BAR_WIDTH_SHARE, Math.min(MIN_BAR_WIDTH, slot - SLOT_GUTTER));
    const barRadius = barWidth < NARROW_BAR_WIDTH ? NARROW_BAR_RADIUS : BAR_RADIUS;
    const gap = barWidth < NARROW_BAR_WIDTH ? NARROW_SEGMENT_GAP : SEGMENT_GAP;
    const scale = height / (axis.top - axis.bottom);
    const zeroY = getYieldZeroY(axis, height);
    const groups = buildGroupRecord();
    const tax: YieldBarRectInterface[] = [];

    buckets.forEach((bucket, index) => {
        const left = getYieldBarCenterX(index, buckets.length, width) - barWidth / 2;
        const merged = mergeSmallSegments(
            YIELD_STACK_GROUPS.map(group =>
                visibleGroups.includes(group) && isPositiveNumber(bucket.total) ? bucket.amounts[group] * scale : 0
            )
        );
        const topIndex = merged.findLastIndex(segment => segment > 0);
        const heights = merged.map((segment, groupIndex) => (groupIndex === topIndex ? Math.max(segment, MIN_SEGMENT_HEIGHT) : segment));
        const taxAmount = bucket.amounts[YieldGroupEnum.TAX];
        const taxHeight = isPositiveNumber(taxAmount) ? Math.min(Math.max(taxAmount * scale, MIN_TAX_HEIGHT), height - zeroY) : 0;
        let bottom = zeroY;

        YIELD_STACK_GROUPS.forEach((group, groupIndex) => {
            const segment = heights.at(groupIndex) ?? 0;
            const isTop = groupIndex === topIndex;
            const drawn = isTop ? segment : Math.max(segment - gap, Math.min(segment, MIN_INNER_SEGMENT_HEIGHT));

            groups[group].push({
                x: left,
                y: bottom - drawn,
                width: barWidth,
                height: drawn,
                radius: buildRadius(drawn, isTop, barRadius),
                isInProgress: bucket.isInProgress
            });
            bottom -= segment;
        });

        tax.push({
            x: left,
            y: zeroY,
            width: barWidth,
            height: taxHeight,
            radius: 0,
            isInProgress: bucket.isInProgress
        });
    });

    return { zeroY, groups, tax };
};
