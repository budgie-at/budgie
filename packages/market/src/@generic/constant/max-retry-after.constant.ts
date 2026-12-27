import * as Context from 'effect/Context';
import * as Duration from 'effect/Duration';

export const MaxRetryAfter = Context.Reference<Duration.Input>('@budgie/market/MaxRetryAfter', {
    defaultValue: () => Duration.infinity
});
