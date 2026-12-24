const BINARY_SEARCH_MIDPOINT_DIVISOR = 2;

export const findLastOffsetIndexAtOrBefore = (offsets: readonly number[], threshold: number): number => {
    'worklet';

    let low = 0;
    let high = offsets.length - 1;
    let result = 0;

    while (low <= high) {
        const middle = Math.floor((low + high) / BINARY_SEARCH_MIDPOINT_DIVISOR);
        const offset = offsets[middle];

        if (typeof offset === 'number' && offset <= threshold) {
            result = middle;
            low = middle + 1;
        } else {
            high = middle - 1;
        }
    }

    return result;
};
