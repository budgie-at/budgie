export const buildSyncLinkIdSql = (payload: string): string =>
    `CASE WHEN json_valid(${payload}) THEN json_extract(${payload}, '$.encryptedFields.linkId') END`;
