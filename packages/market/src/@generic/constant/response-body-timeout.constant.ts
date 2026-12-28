import * as Context from 'effect/Context';
import * as Duration from 'effect/Duration';

export const ResponseBodyTimeout = Context.Reference<Duration.Input>('@budgie/market/ResponseBodyTimeout', {
    defaultValue: () => Duration.infinity
});
