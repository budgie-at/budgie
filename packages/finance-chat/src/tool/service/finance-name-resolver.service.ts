import { AccountRepository, CategoryRepository, TagRepository } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isEmptyArray, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import { FINANCE_TOOL_CANDIDATE_FORMAT } from '../constant/finance-tool-text.constant';
import { FinanceNameSourceEnum } from '../enum/finance-name-source.enum';
import { buildUnresolvedNameResult } from '../utils/build-unresolved-name-result.util';
import { matchesFinanceName } from '../utils/matches-finance-name.util';

import type { FinanceNameMatchInterface } from '../interface/finance-name-match.interface';
import type { FinanceFilterOutcome } from '../type/finance-filter-outcome.type';
import type { Db, DbError, LanguageEnum, TransactionFilterInterface } from '@budgie/contracts';

export class FinanceNameResolverService extends Context.Service<FinanceNameResolverService>()(
    '@budgie/finance-chat/FinanceNameResolverService',
    {
        make: Effect.gen(function* () {
            const categoryRepository = yield* CategoryRepository;
            const tagRepository = yield* TagRepository;
            const accountRepository = yield* AccountRepository;
            const maxCandidates = 3;
            const minStemWordLength = 5;
            const minStemPrefixLength = 4;
            const stemSuffixTrim = 2;
            const wordSeparatorPattern = /[^\p{L}\p{N}]+/gu;

            const applyMatch = {
                [FinanceNameSourceEnum.CATEGORY]: (filters, id) => ({ ...filters, categoryIds: [id] }),
                [FinanceNameSourceEnum.TAG]: (filters, id) => ({ ...filters, tagIds: [id] }),
                [FinanceNameSourceEnum.ACCOUNT]: (filters, id) => ({ ...filters, accountIds: [id] })
            } satisfies Record<FinanceNameSourceEnum, (filters: TransactionFilterInterface, id: number) => TransactionFilterInterface>;

            const resolved = (
                filters: TransactionFilterInterface,
                match: FinanceNameMatchInterface | null,
                unmatchedName: string | null
            ): FinanceFilterOutcome => ({
                isResolved: true,
                isExact: match?.isExact ?? false,
                filters,
                name: match?.title ?? null,
                unmatchedName
            });

            const unresolved = (candidateTitles: readonly string[], isExact: boolean): FinanceFilterOutcome => ({
                isResolved: false,
                isExact,
                result: buildUnresolvedNameResult(candidateTitles)
            });

            const buildStemPrefix = (searchText: string): string | null =>
                searchText.length >= minStemWordLength
                    ? searchText.slice(0, Math.max(minStemPrefixLength, searchText.length - stemSuffixTrim))
                    : null;

            const buildStemTerms = (searchText: string): readonly string[] => {
                const words = searchText.split(wordSeparatorPattern).filter(isNotEmptyString);

                if (words.length <= 1) {
                    const stem = buildStemPrefix(searchText);

                    return isNotEmptyString(stem) ? [stem] : [];
                }

                const needle = searchText.toLowerCase();

                return Array.from(new Set(words.map(buildStemPrefix).filter(isNotEmptyString))).filter(
                    term => term.toLowerCase() !== needle
                );
            };

            const searchWithStem = Effect.fnUntraced(function* <Item extends { readonly id: number }>(
                runQuery: (term: string) => Effect.Effect<readonly Item[], DbError, Db>,
                searchText: string,
                matches: (item: Item) => boolean
            ) {
                const direct = (yield* runQuery(searchText)).filter(matches);

                if (isNotEmptyArray(direct)) {
                    return direct;
                }

                const terms = buildStemTerms(searchText);

                if (isEmptyArray(terms)) {
                    return [];
                }

                const batches = yield* Effect.forEach(terms, runQuery, { concurrency: 'unbounded' });
                const uniqueById = new Map<number, Item>();

                for (const batch of batches) {
                    for (const item of batch) {
                        if (!uniqueById.has(item.id)) {
                            uniqueById.set(item.id, item);
                        }
                    }
                }

                return Array.from(uniqueById.values()).filter(matches);
            });

            const findMatches = Effect.fnUntraced(function* (searchText: string, language: LanguageEnum) {
                const needle = searchText.toLowerCase();
                const [categories, tags, accounts] = yield* Effect.all(
                    [
                        searchWithStem(
                            term => categoryRepository.findBySearchQuery(term, true, language),
                            searchText,
                            category =>
                                matchesFinanceName(category.title, searchText) || matchesFinanceName(category.titleEn ?? '', searchText)
                        ),
                        searchWithStem(
                            term => tagRepository.findBySearchQuery(term),
                            searchText,
                            tag => matchesFinanceName(tag.title, searchText)
                        ),
                        searchWithStem(
                            term => accountRepository.findBySearchQuery(term),
                            searchText,
                            account => matchesFinanceName(account.title, searchText)
                        )
                    ],
                    { concurrency: 'unbounded' }
                );
                const categoryMatches = categories.map((category): FinanceNameMatchInterface => ({
                    source: FinanceNameSourceEnum.CATEGORY,
                    id: category.id,
                    title: category.title,
                    isExact: category.title.toLowerCase() === needle || (category.titleEn ?? '').toLowerCase() === needle
                }));
                const tagMatches = tags.map((tag): FinanceNameMatchInterface => ({
                    source: FinanceNameSourceEnum.TAG,
                    id: tag.id,
                    title: tag.title,
                    isExact: tag.title.toLowerCase() === needle
                }));
                const accountMatches = accounts.map((account): FinanceNameMatchInterface => ({
                    source: FinanceNameSourceEnum.ACCOUNT,
                    id: account.id,
                    title: account.title,
                    isExact: account.title.toLowerCase() === needle
                }));
                const exactMatches = [...categoryMatches, ...tagMatches, ...accountMatches].filter(match => match.isExact);

                if (isNotEmptyArray(exactMatches)) {
                    return exactMatches;
                }

                if (isNotEmptyArray(categoryMatches)) {
                    return categoryMatches;
                }

                return isNotEmptyArray(tagMatches) ? tagMatches : accountMatches;
            });

            return {
                resolveFilters: Effect.fn('FinanceNameResolverService.resolveFilters')(function* (
                    name: string | null,
                    filters: TransactionFilterInterface,
                    language: LanguageEnum
                ) {
                    const searchText = name?.trim();

                    if (!isNotEmptyString(searchText)) {
                        return resolved(filters, null, null);
                    }

                    const candidates = yield* findMatches(searchText, language);

                    if (isEmptyArray(candidates)) {
                        return resolved(filters, null, searchText);
                    }

                    const [match] = candidates;

                    if (candidates.length > 1) {
                        return unresolved(
                            candidates
                                .slice(0, maxCandidates)
                                .map(
                                    candidate =>
                                        `${candidate.title}${FINANCE_TOOL_CANDIDATE_FORMAT.OPEN}${candidate.source.toLowerCase()}${FINANCE_TOOL_CANDIDATE_FORMAT.CLOSE}`
                                ),
                            match.isExact
                        );
                    }

                    return resolved(applyMatch[match.source](filters, match.id), match, null);
                })
            };
        })
    }
) {
    static readonly layer = Layer.effect(FinanceNameResolverService, FinanceNameResolverService.make).pipe(
        Layer.provide([CategoryRepository.layer, TagRepository.layer, AccountRepository.layer])
    );
}
