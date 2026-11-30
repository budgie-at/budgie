import { t } from '@lingui/core/macro';

import { getRootErrorMessage } from './get-root-error-message.util';
import { isAiContentRejected } from './is-ai-content-rejected.util';

export const getAiErrorMessage = (error: unknown): string =>
    isAiContentRejected(error)
        ? t`Apple Intelligence couldn’t process this. You can switch the AI model in AI Settings.`
        : getRootErrorMessage(error);
