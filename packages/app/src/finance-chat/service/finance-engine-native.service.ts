import * as Context from 'effect/Context';

import type { NativeCallError } from '../../@generic/error/native-call.error';
import type * as Effect from 'effect/Effect';

export class FinanceEngineNative extends Context.Service<
    FinanceEngineNative,
    (request: string) => Effect.Effect<string, NativeCallError>
>()('@budgie/app/FinanceEngineNative') {}
