import { t } from '@lingui/core/macro';
import * as Predicate from 'effect/Predicate';
import * as Schema from 'effect/Schema';

import { AppleIntelligenceUnavailableError } from '../error/apple-intelligence-unavailable.error';

import { getRootErrorMessage } from './get-root-error-message.util';
import { isAiContentRejected } from './is-ai-content-rejected.util';

const isAppleIntelligenceUnavailable = Schema.is(AppleIntelligenceUnavailableError);

export const getAiErrorMessage = (error: unknown): string => {
    if (isAiContentRejected(error)) {
        return t`Apple Intelligence couldn’t process this. You can switch the AI model in AI Settings.`;
    }

    if (isAppleIntelligenceUnavailable(error) || (Predicate.hasProperty(error, 'cause') && isAppleIntelligenceUnavailable(error.cause))) {
        return t`Apple Intelligence isn’t available right now. You can switch the AI model in AI Settings.`;
    }

    return getRootErrorMessage(error);
};
