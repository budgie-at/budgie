import { AccountRepository, CategoryRepository, TagRepository } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isEmptyArray, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import { FINANCE_TOOL_CANDIDATE_FORMAT } from '../constant/finance-tool-text.constant';
import { FinanceNameSourceEnum } from '../enum/finance-name-source.enum';
import { buildUnresolvedNameResult } from '../utils/build-unresolved-name-result.util';

import type { FinanceNameMatchInterface } from '../interface/finance-name-match.interface';
import type { FinanceFilterOutcome } from '../type/finance-filter-outcome.type';
import type { LanguageEnum, TransactionFilterInterface } from '@budgie/contracts';

export class FinanceNameResolverService extends Context.Service<FinanceNameResolverService>()(
    '@budgie/finance-chat/FinanceNameResolverService',
    {
        make: Effect.gen(function* () {
            const categoryRepository = yield* CategoryRepository;
            const tagRepository = yield* TagRepository;
            const accountRepository = yield* AccountRepository;
            const maxCandidates = 3;

            const applyMatch = {
                [FinanceNameSourceEnum.CATEGORY]: (filters, id) => ({ ...filters, categoryIds: [id] }),
                [FinanceNameSourceEnum.TAG]: (filters, id) => ({ ...filters, tagIds: [id] }),
                [FinanceNameSourceEnum.ACCOUNT]: (filters, id) => ({ ...filters, accountIds: [id] })
            } satisfies Record<FinanceNameSourceEnum, (filters: TransactionFilterInterface, id: number) => TransactionFilterInterface>;

            const resolved = (
                filters: TransactionFilterInterface,
                name: string | null,
                unmatchedName: string | null
            ): FinanceFilterOutcome => ({
                isResolved: true,
                filters,
                name,
                unmatchedName
            });

            const unresolved = (candidateTitles: readonly string[]): FinanceFilterOutcome => ({
                isResolved: false,
                result: buildUnresolvedNameResult(candidateTitles)
            });

            const findMatches = Effect.fnUntraced(function* (searchText: string, language: LanguageEnum) {
                const needle = searchText.toLowerCase();
                const categories = (yield* categoryRepository.findBySearchQuery(searchText, true, language)).filter(
                    category => category.title.toLowerCase().includes(needle) || (category.titleEn ?? '').toLowerCase().includes(needle)
                );

                if (isNotEmptyArray(categories)) {
                    return categories.map((category): FinanceNameMatchInterface => ({
                        source: FinanceNameSourceEnum.CATEGORY,
                        id: category.id,
                        title: category.title
                    }));
                }

                const tags = (yield* tagRepository.findBySearchQuery(searchText)).filter(tag => tag.title.toLowerCase().includes(needle));

                if (isNotEmptyArray(tags)) {
                    return tags.map((tag): FinanceNameMatchInterface => ({
                        source: FinanceNameSourceEnum.TAG,
                        id: tag.id,
                        title: tag.title
                    }));
                }

                const accounts = (yield* accountRepository.findBySearchQuery(searchText)).filter(account =>
                    account.title.toLowerCase().includes(needle)
                );

                return accounts.map((account): FinanceNameMatchInterface => ({
                    source: FinanceNameSourceEnum.ACCOUNT,
                    id: account.id,
                    title: account.title
                }));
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

                    const matches = yield* findMatches(searchText, language);
                    const needle = searchText.toLowerCase();
                    const exactMatches = matches.filter(match => match.title.toLowerCase() === needle);
                    const candidates = isNotEmptyArray(exactMatches) ? exactMatches : matches;

                    if (isEmptyArray(candidates)) {
                        return resolved(filters, null, searchText);
                    }

                    if (candidates.length > 1) {
                        return unresolved(
                            candidates
                                .slice(0, maxCandidates)
                                .map(
                                    candidate =>
                                        `${candidate.title}${FINANCE_TOOL_CANDIDATE_FORMAT.OPEN}${candidate.source.toLowerCase()}${FINANCE_TOOL_CANDIDATE_FORMAT.CLOSE}`
                                )
                        );
                    }

                    const [match] = candidates;

                    return resolved(applyMatch[match.source](filters, match.id), match.title, null);
                })
            };
        })
    }
) {
    static readonly layer = Layer.effect(FinanceNameResolverService, FinanceNameResolverService.make).pipe(
        Layer.provide([CategoryRepository.layer, TagRepository.layer, AccountRepository.layer])
    );
}
