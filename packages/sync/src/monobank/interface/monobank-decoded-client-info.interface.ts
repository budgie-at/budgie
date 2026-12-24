import type { monobankAccountMapper } from '../mapper/monobank-account.mapper';
import type { monobankJarMapper } from '../mapper/monobank-jar.mapper';

export interface MonobankDecodedClientInfoInterface {
    readonly name: string;
    readonly accounts: ReturnType<typeof monobankAccountMapper>[];
    readonly jars: ReturnType<typeof monobankJarMapper>[];
}
