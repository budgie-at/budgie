import { BANK_EXTERNAL_SOURCES } from '@budgie/contracts';

export const buildIsBankRowSql = (alias: string): string =>
    `(${alias}.external_source IN (${BANK_EXTERNAL_SOURCES.map(source => `'${source}'`).join(', ')}) AND COALESCE(${alias}.external_id, '') != '')`;
