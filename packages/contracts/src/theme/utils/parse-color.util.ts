import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { CSS_NAMED_COLORS } from '../constant/css-named-colors.constant';

import { rgb } from './rgb.util';

import type { RgbaColorInterface } from '../interface/rgba-color.interface';

const HEX_PATTERN = /^#?(?<digits>[\da-f]{8}|[\da-f]{6}|[\da-f]{3})$/u;
const RGB_PATTERN = /^rgba?\(\s*(\d{1,3})\s*[\s,]\s*(\d{1,3})\s*[\s,]\s*(\d{1,3})(?:\s*[\s,/]\s*(\d*\.?\d+))?\s*\)$/u;
const MAX_CHANNEL = 255;
const ALPHA_PRECISION = 3;
const SHORT_HEX_LENGTH = 3;
const FULL_HEX_ALPHA_LENGTH = 8;
const NAME_SEPARATOR_PATTERN = /[\s_-]+/gu;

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
    const match = RGB_PATTERN.exec(text);

    if (!isDefined(match)) {
        return null;
    }

    const red = Number(match[1]);
    const green = Number(match[2]);
    const blue = Number(match[3]);
    const alpha = isNotEmptyString(match[4]) ? Number(match[4]) : 1;
    const isInRange = [red, green, blue].every(channel => channel <= MAX_CHANNEL) && alpha <= 1;

    return isInRange ? rgb(red, green, blue, alpha) : null;
};

const parseNamed = (text: string): RgbaColorInterface | null => {
    const nameKey = text.replaceAll(NAME_SEPARATOR_PATTERN, '');

    return Object.hasOwn(CSS_NAMED_COLORS, nameKey) ? parseHex(CSS_NAMED_COLORS[nameKey] ?? '') : null;
};

export const parseColor = (value: string): RgbaColorInterface | null => {
    const text = value.trim().toLowerCase();

    return parseHex(text) ?? parseRgbFunction(text) ?? parseNamed(text);
};
