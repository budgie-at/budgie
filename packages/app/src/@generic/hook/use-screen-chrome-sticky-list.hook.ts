import { use, useEffect, useEffectEvent, useRef } from 'react';
import { useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useScreenChrome } from '@rnw-community/react-native-screen-chrome';
import { isDefined } from '@rnw-community/shared';

import { StickySectionHeaderBackdrop } from '../component/sticky-section-header-backdrop/sticky-section-header-backdrop';
import { ScreenChromeStickyHeadersContext } from '../context/screen-chrome-sticky-headers.context';
import { areNumberArraysEqual } from '../utils/are-number-arrays-equal.util';
import { getScreenChromeStickyLine } from '../utils/get-screen-chrome-sticky-line.util';

import type { ScreenChromeStickyHeaderMetricInterface } from '../interface/screen-chrome-sticky-header-metric.interface';
import type { ScreenChromeStickyHeaderSourceInterface } from '../interface/screen-chrome-sticky-header-source.interface';
import type { ScreenChromeStickyHeadersContextInterface } from '../interface/screen-chrome-sticky-headers-context.interface';
import type { LegendListMetrics, LegendListRef } from '@legendapp/list/react-native';

export const areStickyHeaderMetricsEqual = (
    left: readonly ScreenChromeStickyHeaderMetricInterface[],
    right: readonly ScreenChromeStickyHeaderMetricInterface[]
): boolean =>
    left.length === right.length &&
    left.every((metric, index) => metric.offset === right[index].offset && metric.height === right[index].height);

const areStickyHeaderMetricsMatching = (
    previousMetrics: readonly ScreenChromeStickyHeaderMetricInterface[],
    indices: readonly number[],
    state: ReturnType<LegendListRef['getState']> | undefined,
    offsetBase: number
): boolean =>
    previousMetrics.length === indices.length &&
    indices.every((itemIndex, index) => {
        const offset = (state?.positionAtIndex(itemIndex) ?? Number.POSITIVE_INFINITY) + offsetBase;
        const height = state?.sizeAtIndex(itemIndex) ?? 0;

        return previousMetrics[index].offset === offset && previousMetrics[index].height === height;
    });

const buildStickyHeaderMetrics = (
    indices: readonly number[],
    state: ReturnType<LegendListRef['getState']> | undefined,
    offsetBase: number
): readonly ScreenChromeStickyHeaderMetricInterface[] =>
    indices.map(index => ({
        offset: (state?.positionAtIndex(index) ?? Number.POSITIVE_INFINITY) + offsetBase,
        height: state?.sizeAtIndex(index) ?? 0
    }));

const pickStickyHeaderSource = (source: ScreenChromeStickyHeaderSourceInterface) => ({
    indices: source.indices,
    horizontalInset: source.horizontalInset,
    contentKey: source.contentKey,
    extraContentKey: source.extraContentKey
});

const isSameStickyHeaderSource = (
    previous: Pick<ScreenChromeStickyHeaderSourceInterface, 'indices' | 'horizontalInset' | 'contentKey' | 'extraContentKey'> | null,
    source: ScreenChromeStickyHeaderSourceInterface
): boolean =>
    isDefined(previous) &&
    previous.horizontalInset === source.horizontalInset &&
    previous.contentKey === source.contentKey &&
    previous.extraContentKey === source.extraContentKey &&
    areNumberArraysEqual(previous.indices, source.indices);

export const useScreenChromeStickyList = (
    source: ScreenChromeStickyHeaderSourceInterface,
    contentInsetTop: number,
    headerHeightAboveList: number
) => {
    const context = use(ScreenChromeStickyHeadersContext);
    const { config } = useScreenChrome();
    const { top } = useSafeAreaInsets();
    const listRef = useRef<Pick<LegendListRef, 'getState'> | null>(null);
    const headerHeight = useSharedValue(0);
    const lastPublishedRef = useRef<Pick<
        ScreenChromeStickyHeaderSourceInterface,
        'indices' | 'horizontalInset' | 'contentKey' | 'extraContentKey'
    > | null>(null);
    const lastMetricsContextRef = useRef<ScreenChromeStickyHeadersContextInterface | null>(null);
    const lastMetricsRef = useRef<readonly ScreenChromeStickyHeaderMetricInterface[] | null>(null);

    const publish = () => {
        if (!isDefined(context)) {
            return;
        }

        const state = listRef.current?.getState();
        const offsetBase = headerHeight.get() + contentInsetTop;
        const previousMetrics = lastMetricsRef.current;

        if (
            lastMetricsContextRef.current === context &&
            isDefined(previousMetrics) &&
            areStickyHeaderMetricsMatching(previousMetrics, source.indices, state, offsetBase)
        ) {
            return;
        }

        const nextMetrics = buildStickyHeaderMetrics(source.indices, state, offsetBase);

        lastMetricsContextRef.current = context;
        lastMetricsRef.current = nextMetrics;
        context.metrics.set(nextMetrics);
    };
    const onMetricsChange = (metrics: LegendListMetrics) => {
        headerHeight.set(metrics.headerSize);
        publish();
    };
    const syncSource = useEffectEvent(() => {
        context?.viewportTop.set(top + headerHeightAboveList);

        if (!isSameStickyHeaderSource(lastPublishedRef.current, source)) {
            lastPublishedRef.current = pickStickyHeaderSource(source);
            context?.setSource(source);
            publish();
        }
    });

    useEffect(() => {
        syncSource();
    }, [
        context,
        source.horizontalInset,
        source.contentKey,
        source.extraContentKey,
        source.indices,
        top,
        contentInsetTop,
        headerHeightAboveList
    ]);

    const handleUnmount = useEffectEvent(() => {
        lastPublishedRef.current = null;
        lastMetricsContextRef.current = null;
        lastMetricsRef.current = null;
        context?.setSource(null);
        context?.metrics.set([]);
    });
    useEffect(() => () => void handleUnmount(), []);

    return {
        handleListRef: (list: Pick<LegendListRef, 'getState'> | null) => {
            listRef.current = list;
        },
        onMetricsChange,
        publish,
        stickyHeaderConfig: {
            offset:
                getScreenChromeStickyLine(headerHeightAboveList, config.collapsedHeaderHeight ?? config.headerHeight) -
                headerHeightAboveList,
            backdropComponent: StickySectionHeaderBackdrop
        }
    };
};
