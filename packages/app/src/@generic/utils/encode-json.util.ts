import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

const encodeUnknownJson = Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

export const encodeJson = (value: unknown) => encodeUnknownJson(value).pipe(Effect.orDie);
