import {
    CATEGORY_TAG_SUGGESTION_LIMIT,
    TagEntityTable,
    TagRepository,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionTagsEntityTable
} from '@budgie/contracts';

import { databaseQueryFamily } from '../../@generic/utils/database-query-family.util';

export const categoryTagUsageAtom = databaseQueryFamily(
    [TagEntityTable, TransactionTagsEntityTable, TransactionEntityTable, TransactionEntryEntityTable],
    TagRepository,
    (tagRepository, categoryId: number) => tagRepository.findCategoryTagUsage(categoryId, CATEGORY_TAG_SUGGESTION_LIMIT)
);
