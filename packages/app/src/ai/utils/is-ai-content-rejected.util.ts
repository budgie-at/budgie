import * as Predicate from 'effect/Predicate';
import * as Schema from 'effect/Schema';

import { AiContentRejectedError } from '../error/ai-content-rejected.error';

const isContentRejectedError = Schema.is(AiContentRejectedError);

export const isAiContentRejected = (error: unknown): boolean =>
    isContentRejectedError(error) || (Predicate.hasProperty(error, 'cause') && isContentRejectedError(error.cause));
