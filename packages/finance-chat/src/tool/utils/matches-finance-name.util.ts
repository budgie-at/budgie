import { isEmptyArray, isNotEmptyString } from '@rnw-community/shared';

const WORD_SEPARATOR_PATTERN = /[^\p{L}\p{N}]+/gu;
const MIN_STEM_WORD_LENGTH = 5;
const MIN_STEM_PREFIX_LENGTH = 4;
const STEM_SUFFIX_TRIM = 2;

const splitWords = (text: string): readonly string[] => text.split(WORD_SEPARATOR_PATTERN).filter(isNotEmptyString);

const matchesWord = (candidateWords: readonly string[], searchWord: string): boolean => {
    if (searchWord.length >= MIN_STEM_WORD_LENGTH) {
        const stem = searchWord.slice(0, Math.max(MIN_STEM_PREFIX_LENGTH, searchWord.length - STEM_SUFFIX_TRIM));

        return candidateWords.some(candidateWord => candidateWord.startsWith(stem) || candidateWord.includes(searchWord));
    }

    return candidateWords.some(candidateWord => candidateWord.includes(searchWord));
};

export const matchesFinanceName = (candidateTitle: string, searchText: string): boolean => {
    const haystack = candidateTitle.trim().toLowerCase();
    const needle = searchText.trim().toLowerCase();

    if (!isNotEmptyString(haystack) || !isNotEmptyString(needle)) {
        return false;
    }

    if (haystack.includes(needle)) {
        return true;
    }

    const needleWords = splitWords(needle);
    const candidateWords = splitWords(haystack);

    if (isEmptyArray(needleWords) || isEmptyArray(candidateWords)) {
        return false;
    }

    return needleWords.every(word => matchesWord(candidateWords, word));
};
