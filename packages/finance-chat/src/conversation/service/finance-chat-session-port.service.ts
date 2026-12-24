import * as Context from 'effect/Context';

import type { Db, DbError } from '@budgie/contracts';
import type * as Effect from 'effect/Effect';
import type * as Scope from 'effect/Scope';

export class FinanceChatSessionPort extends Context.Service<FinanceChatSessionPort, () => Effect.Effect<void, DbError, Scope.Scope | Db>>()(
    '@budgie/finance-chat/FinanceChatSessionPort'
) {}
