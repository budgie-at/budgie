import { SuggestionStatus } from '@budgie/ai';
import { EMBEDDING_TAG_SUGGESTION_LIMIT } from '@budgie/categorization';
import {
    TagEntityTable,
    TagRepository,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionTagsEntityTable
} from '@budgie/contracts';
import * as AsyncResult from 'effect/reactivity/AsyncResult';

import { useLiveAtomState } from '../../@generic/hook/use-live-atom-value.hook';
import { databaseQueryFamily } from '../../@generic/utils/database-query-family.util';

const categoryTagUsageAtom = databaseQueryFamily(
    [TagEntityTable, TransactionTagsEntityTable, TransactionEntityTable, TransactionEntryEntityTable],
    TagRepository,
    (tagRepository, categoryId: number) => tagRepository.findCategoryTagUsage(categoryId, EMBEDDING_TAG_SUGGESTION_LIMIT)
);

export const useCategoryTagUsageQuery = (categoryId: number) => {
    const { result, isCurrentInitial } = useLiveAtomState(categoryTagUsageAtom(categoryId));
    const status: SuggestionStatus = isCurrentInitial ? 'loading' : 'success';

    return { tags: isCurrentInitial ? [] : AsyncResult.getOrElse(result, () => []), status };
};
