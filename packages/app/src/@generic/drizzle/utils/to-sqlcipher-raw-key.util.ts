export const toSqlcipherRawKey = (key: string, salt: string): string => `x'${key}${salt}'`;
