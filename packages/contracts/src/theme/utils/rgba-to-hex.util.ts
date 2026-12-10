import type { RgbaColorInterface } from '../interface/rgba-color.interface';

const MAX_CHANNEL = 255;

const toHexByte = (value: number): string =>
    Math.round(Math.min(MAX_CHANNEL, Math.max(0, value)))
        .toString(16)
        .padStart(2, '0')
        .toUpperCase();

export const rgbaToHex = ({ red, green, blue, alpha }: RgbaColorInterface): string =>
    `#${toHexByte(red)}${toHexByte(green)}${toHexByte(blue)}${alpha < 1 ? toHexByte(alpha * MAX_CHANNEL) : ''}`;
