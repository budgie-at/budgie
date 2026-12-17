import {
    CATEGORY_TAG_SUGGESTION_LIMIT,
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
    (tagRepository, categoryId: number) => tagRepository.findCategoryTagUsage(categoryId, CATEGORY_TAG_SUGGESTION_LIMIT)
);

export const useCategoryTagUsageQuery = (categoryId: number, enabled: boolean) => {
    const { result, isCurrentInitial } = useLiveAtomState(categoryTagUsageAtom(enabled ? categoryId : 0));

    return {
        tags: isCurrentInitial ? [] : AsyncResult.getOrElse(result, () => []).map(row => row.tag),
        isLoading: isCurrentInitial
    };
};
