import { TransactionTypeEnum } from '@budgie/contracts';

import { buildHasMergedMemberSql } from './build-has-merged-member-sql.util';

export const buildHasSourceExpenseSql = (transferAlias: string): string =>
    buildHasMergedMemberSql(
        `${transferAlias}.id`,
        `member.type = '${TransactionTypeEnum.EXPENSE}' AND member.from_account_id = ${transferAlias}.from_account_id`
    );
