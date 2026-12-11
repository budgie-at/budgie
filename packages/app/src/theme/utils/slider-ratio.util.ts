export const sliderRatio = (value: number, minimum: number, maximum: number): number => {
    'worklet';

    return (value - minimum) / (maximum - minimum);
};
