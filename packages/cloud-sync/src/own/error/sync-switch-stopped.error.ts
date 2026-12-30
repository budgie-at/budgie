import * as Schema from 'effect/Schema';

import { SyncSwitchStopEnum } from '../enum/sync-switch-stop.enum';

export class SyncSwitchStoppedError extends Schema.TaggedError<SyncSwitchStoppedError, { readonly brand: unique symbol }>()(
    'SyncSwitchStoppedError',
    { reason: Schema.Enum(SyncSwitchStopEnum) }
) {}
