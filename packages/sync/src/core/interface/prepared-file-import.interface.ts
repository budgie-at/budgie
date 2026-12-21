import type { ParsedFileResultInterface } from './parsed-file-result.interface';
import type { AccountEntityInterface } from '@budgie/contracts';

export interface PreparedFileImportInterface<Meta> extends ParsedFileResultInterface {
    readonly resolvedAccounts: ReadonlyMap<string, AccountEntityInterface>;
    readonly meta: Meta;
}
