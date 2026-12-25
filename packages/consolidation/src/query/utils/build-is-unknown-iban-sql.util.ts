export const buildIsUnknownIbanSql = (ibanSql: string): string =>
    `NOT EXISTS (SELECT 1 FROM accounts own_account WHERE own_account.iban = NULLIF(${ibanSql}, '') AND own_account.deleted_at IS NULL)`;
