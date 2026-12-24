import { buildConsolidationMemberSyncIdsSql } from './build-consolidation-member-sync-ids-sql.util';
import { buildNotRejectedGroupSql } from './build-not-rejected-group-sql.util';

export const buildNotRejectedMembersSql = (rootIdSqls: readonly string[]): string =>
    buildNotRejectedGroupSql(buildConsolidationMemberSyncIdsSql(rootIdSqls));
