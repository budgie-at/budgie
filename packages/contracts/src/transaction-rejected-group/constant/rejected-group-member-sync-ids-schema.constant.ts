import * as Schema from 'effect/Schema';

export const RejectedGroupMemberSyncIdsSchema = Schema.Array(Schema.String).pipe(Schema.fromJsonString);
