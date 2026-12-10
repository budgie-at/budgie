import * as Context from 'effect/Context';

import type { ThemeModeEnum } from '@budgie/contracts';
import type * as Effect from 'effect/Effect';

export class FinanceChatSystemMode extends Context.Service<FinanceChatSystemMode, Effect.Effect<ThemeModeEnum>>()(
    '@budgie/finance-chat/FinanceChatSystemMode'
) {}
