import * as Result from 'effect/Result';

import { isDefined } from '@rnw-community/shared';

const MAX_REGEX_LENGTH = 200;
const MAX_REGEX_CACHE_SIZE = 512;
const NESTED_QUANTIFIER_PATTERN = /([+*}])\)?[+*{]/u;
const regexCache = new Map<string, RegExp | null>();

export const compileRuleRegex = (pattern: string): RegExp | null => {
    if (regexCache.has(pattern)) {
        return regexCache.get(pattern) ?? null;
    }

    const compiled =
        pattern.length > MAX_REGEX_LENGTH || NESTED_QUANTIFIER_PATTERN.test(pattern)
            ? null
            : Result.getOrNull(Result.try(() => new RegExp(pattern, 'iu')));

    if (regexCache.size >= MAX_REGEX_CACHE_SIZE) {
        const oldestKey = regexCache.keys().next().value;

        if (isDefined(oldestKey)) {
            regexCache.delete(oldestKey);
        }
    }

    regexCache.set(pattern, compiled);

    return compiled;
};
