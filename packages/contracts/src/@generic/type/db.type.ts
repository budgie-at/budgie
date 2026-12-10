import type { relations } from '../../relations';
import type { DbQueryEffectHKTInterface } from '../interface/db-query-effect-hkt.interface';
import type { EffectSqliteClientOptionsInterface } from '../interface/effect-sqlite-client-options.interface';
import type { SQLiteEffectDatabase, SQLiteEffectWithReplicas } from 'drizzle-orm/sqlite-core/effect';
import type * as SqlClient from 'effect/sql/SqlClient';

export type DbConnectionType = SQLiteEffectDatabase<DbQueryEffectHKTInterface, unknown, typeof relations> & {
    readonly $client: SqlClient.SqlClient;
    readonly $onMutate: NonNullable<EffectSqliteClientOptionsInterface['onMutate']>;
    readonly $runQuery: EffectSqliteClientOptionsInterface['runQuery'];
};

export type DB = SQLiteEffectWithReplicas<DbConnectionType>;
