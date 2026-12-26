import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { SYNC_CHANGED_COLUMNS_SCHEMA } from '../constant/sync-changed-columns-schema.constant';

export const readChangedColumns = (changedColumns: string): readonly string[] =>
    Option.getOrElse(Schema.decodeOption(SYNC_CHANGED_COLUMNS_SCHEMA)(changedColumns), () => []);
