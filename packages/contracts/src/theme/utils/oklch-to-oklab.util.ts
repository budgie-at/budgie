import type { OklabColorInterface } from '../interface/oklab-color.interface';
import type { OklchColorInterface } from '../interface/oklch-color.interface';

const HALF_TURN_DEGREES = 180;

export const oklchToOklab = ({ lightness, chroma, hue }: OklchColorInterface): OklabColorInterface => {
    const radians = (hue * Math.PI) / HALF_TURN_DEGREES;

    return { lightness, axisA: chroma * Math.cos(radians), axisB: chroma * Math.sin(radians) };
};
