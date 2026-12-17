import { EMBEDDING_TAG_SUGGESTION_LIMIT } from '@budgie/categorization';
import {
    TagEntityInterface,
    TagEntityTable,
    TagRepository,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionTagsEntityTable
} from '@budgie/contracts';
import * as Effect from 'effect/Effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';

import { isPositiveNumber } from '@rnw-community/shared';

import { useLiveAtomState } from '../../@generic/hook/use-live-atom-value.hook';
import { databaseQueryFamily } from '../../@generic/utils/database-query-family.util';

const categoryTagUsageAtom = databaseQueryFamily(
    [TagEntityTable, TransactionTagsEntityTable, TransactionEntityTable, TransactionEntryEntityTable],
    TagRepository,
    (tagRepository, categoryId: number) =>
        Effect.map(tagRepository.findCategoryTagUsage(categoryId, EMBEDDING_TAG_SUGGESTION_LIMIT), rows => rows.map(row => row.tag))
);

const emptyCategoryTagUsageAtom = Atom.make(AsyncResult.success<TagEntityInterface[]>([]));

export const useCategoryTagUsageQuery = (categoryId: number) => {
    const { result, isCurrentInitial } = useLiveAtomState(
        isPositiveNumber(categoryId) ? categoryTagUsageAtom(categoryId) : emptyCategoryTagUsageAtom
    );

    return {
        tags: isCurrentInitial ? [] : AsyncResult.getOrElse(result, () => []),
        isLoading: isCurrentInitial
    };
};
