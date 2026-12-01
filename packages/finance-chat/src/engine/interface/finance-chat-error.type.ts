import type { ChatContextExceededError } from '../error/chat-context-exceeded.error';
import type { ChatGuardrailError } from '../error/chat-guardrail.error';
import type { ChatModelUnavailableError } from '../error/chat-model-unavailable.error';
import type { ChatTimeoutError } from '../error/chat-timeout.error';
import type { UnsupportedLanguageError } from '../error/unsupported-language.error';
import type { DbError } from '@budgie/contracts';

export type FinanceChatError =
    | ChatModelUnavailableError
    | UnsupportedLanguageError
    | ChatContextExceededError
    | ChatGuardrailError
    | ChatTimeoutError
    | DbError;
