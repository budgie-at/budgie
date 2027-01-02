import { and, eq, inArray, or } from 'drizzle-orm';

import { deriveSeedSyncId } from '../../cloud-sync/utils/derive-seed-sync-id.util';
import { BORROWING_CATEGORY_SEED_KEY } from '../constant/borrowing-category-seed-key.constant';
import { LENDING_CATEGORY_SEED_KEY } from '../constant/lending-category-seed-key.constant';
import { CategoryEntityTable } from '../table/category-entity.table';

export const buildSelectableCategoryCondition = (syncZone: string) =>
    and(
        eq(CategoryEntityTable.syncZone, syncZone),
        or(
            eq(CategoryEntityTable.isSystemCategory, false),
            inArray(CategoryEntityTable.syncId, [
                deriveSeedSyncId(LENDING_CATEGORY_SEED_KEY),
                deriveSeedSyncId(BORROWING_CATEGORY_SEED_KEY)
            ])
        )
    );
