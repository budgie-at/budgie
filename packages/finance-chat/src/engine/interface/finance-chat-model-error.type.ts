import type { ChatContextExceededError } from '../error/chat-context-exceeded.error';
import type { ChatGuardrailError } from '../error/chat-guardrail.error';
import type { ChatModelUnavailableError } from '../error/chat-model-unavailable.error';
import type { UnsupportedLanguageError } from '../error/unsupported-language.error';
import type { FinanceToolError } from './finance-tool-error.type';

export type FinanceChatModelError =
    | ChatModelUnavailableError
    | UnsupportedLanguageError
    | ChatContextExceededError
    | ChatGuardrailError
    | FinanceToolError;
