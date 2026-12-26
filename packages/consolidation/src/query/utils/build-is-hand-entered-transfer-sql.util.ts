import { TransactionTypeEnum } from '@budgie/contracts';

export const buildIsHandEnteredTransferSql = (alias: string): string =>
    `(${alias}.type = '${TransactionTypeEnum.TRANSFER}' AND ${alias}.external_source IS NULL AND ${alias}.consolidation_type IS NULL)`;
