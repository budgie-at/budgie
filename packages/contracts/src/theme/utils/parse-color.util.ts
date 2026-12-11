import { isDefined, isString } from '@rnw-community/shared';

import { CSS_NAMED_COLORS } from '../constant/css-named-colors.constant';

import { rgb } from './rgb.util';

import type { RgbaColorInterface } from '../interface/rgba-color.interface';

const HEX_PATTERN = /^#?(?<digits>[\da-f]{8}|[\da-f]{6}|[\da-f]{3})$/u;
const RGB_PATTERN = /^rgba?\((?<body>[^()]*)\)$/u;
const RGB_SEPARATOR_PATTERN = /[\s,/]+/u;
const CHANNEL_PATTERN = /^\d{1,3}$/u;
const ALPHA_PATTERN = /^(?:\d+\.?\d*|\.\d+)$/u;
const MIN_RGB_TOKENS = 3;
const MAX_RGB_TOKENS = 4;
const MAX_INPUT_LENGTH = 64;
const MAX_CHANNEL = 255;
const ALPHA_PRECISION = 3;
const SHORT_HEX_LENGTH = 3;
const FULL_HEX_ALPHA_LENGTH = 8;

const expandHexDigits = (digits: string): string =>
    digits.length === SHORT_HEX_LENGTH ? Array.from(digits, digit => `${digit}${digit}`).join('') : digits;

const hexByte = (hex: string, index: number): number => Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);

const parseHex = (text: string): RgbaColorInterface | null => {
    const digits = HEX_PATTERN.exec(text)?.groups?.['digits'];

    if (!isDefined(digits)) {
        return null;
    }

    const hex = expandHexDigits(digits);
    const alpha = hex.length === FULL_HEX_ALPHA_LENGTH ? Number((hexByte(hex, 3) / MAX_CHANNEL).toFixed(ALPHA_PRECISION)) : 1;

    return rgb(hexByte(hex, 0), hexByte(hex, 1), hexByte(hex, 2), alpha);
};

const parseRgbFunction = (text: string): RgbaColorInterface | null => {
    const body = RGB_PATTERN.exec(text)?.groups?.['body'];

    if (!isDefined(body)) {
        return null;
    }

    const tokens = body.trim().split(RGB_SEPARATOR_PATTERN);
    const [red, green, blue, alphaToken] = tokens;
    const channels = [red, green, blue].map(token => (isString(token) && CHANNEL_PATTERN.test(token) ? Number(token) : Number.NaN));
    const alpha = isString(alphaToken) ? Number(ALPHA_PATTERN.test(alphaToken) ? alphaToken : Number.NaN) : 1;
    const isShapeValid = tokens.length >= MIN_RGB_TOKENS && tokens.length <= MAX_RGB_TOKENS;
    const isInRange = [...channels].every(channel => channel <= MAX_CHANNEL) && alpha <= 1;

    return isShapeValid && isInRange ? rgb(channels[0] ?? Number.NaN, channels[1] ?? Number.NaN, channels[2] ?? Number.NaN, alpha) : null;
};

const parseNamed = (text: string): RgbaColorInterface | null => {
    const nameKey = text.replaceAll(' ', '').replaceAll('-', '').replaceAll('_', '');

    return Object.hasOwn(CSS_NAMED_COLORS, nameKey) ? parseHex(CSS_NAMED_COLORS[nameKey] ?? '') : null;
};

export const parseColor = (value: string): RgbaColorInterface | null => {
    const text = value.trim().toLowerCase();

    if (text.length > MAX_INPUT_LENGTH) {
        return null;
    }

    return parseHex(text) ?? parseRgbFunction(text) ?? parseNamed(text);
};
