import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { SYNC_UNIT_SCHEMA } from '../constant/sync-doc-schema.constant';

import type { EncodedSyncFieldsType } from '../../mapping/type/encoded-sync-fields.type';

const decodeLines = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Array(SYNC_UNIT_SCHEMA)));

export const readSyncLines = (entries: unknown): readonly EncodedSyncFieldsType[] => Option.getOrElse(decodeLines(entries), () => []);
