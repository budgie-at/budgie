import { rgb } from '../../src/theme/utils/rgb.util';

export const parseRgb = (value: string | undefined) => {
    const [red = 0, green = 0, blue = 0] = (value ?? '').match(/[\d.]+/gu)?.map(Number) ?? [];

    return rgb(red, green, blue);
};
