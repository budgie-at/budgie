# @budgie/ai

Pure TypeScript AI package — no React dependencies. Provides translation, voice extraction and the on-device finance chat loop.

## Architecture

- **Chat model**: Qwen3 1.7B Q4_K_M — translation, extraction, categorization, finance chat (Apple Foundation Models is the other finance chat model, added in `packages/app`)
- **Embeddings** moved to `packages/categorization` (`EmbeddingService`, `EmbeddingSuggestionService`); this package no longer owns them

`ChatInvoker`, `FinanceChatModel` and `FinanceToolset` are ports: `Context.Service` keys without a layer. The app provides them from its llama.rn services and the Apple module (one `FinanceChatModel` router reads the model setting on every call). `ChatInvoker` methods fail with `AiInvokeError`.

## Key Patterns

- **Effect services**: `TranslationLlmService`, `VoiceLlmService` and `FinanceChatService` are `Context.Service` classes with `static layer`; `make` resolves the ports and methods keep `R = Db`. No `throw`; validation is Effect Schema only
- **Finance chat** (`src/finance-chat`): `FinanceChatService.ask(input)` returns a `Stream<FinanceChatEvent, FinanceChatError, Db>`. It reads the profile from the port, builds the prompt, trims history (newest turns that fit the profile's token budget, each assistant turn with a one-line `[TOOL period=… filter=…]` footer), passes the adapter a tool executor and maps events. The executor decodes arguments with the tool definition's own `Schema` (undeclared properties rejected), allows `FINANCE_CHAT_MAX_TOOL_CALLS` calls per question ("Tool budget exhausted…" from the next call, a model-facing string), returns one decode error text to the model then ends the turn with an `ANSWER_FALLBACK` event (reason enum, no sources; the UI localizes it), sanitizes database strings, names, period and note (control tokens, newlines; values and names also cut to 60 code points), caps rows and characters per profile and records the "Based on" sources
- **Ports are stateless per call**: `profile`, `respond` and `countTokens` are evaluated on every `ask`; the service caches nothing across asks, so the app's router can switch models between questions. Adapters size everything from `request.profile` and pass executor failures through unchanged
- **Tool schemas**: derived with `Schema.toJsonSchemaDocument(schema, { onExcessProperty: 'error' })`, so every object is closed (`additionalProperties: false`); a tool without arguments becomes `{ type: 'object', properties: {}, additionalProperties: false }`; a schema that needs a `$ref`/definition or is not an object makes building the service die. Use `Schema.optionalKey` for optional arguments (`Schema.optional` renders as `anyOf` with `null`)
- **Tools are defined in the app** with `makeFinanceToolDefinition(name, description, schema, run)`; `run` returns `Effect<FinanceToolResultInterface, DbError, Db>` with pre-formatted strings. Single-consumer helpers of the service are `make` locals, tested through the service with the scripted fake model in `test/harness`
- **Privacy**: no question, answer, tool argument or tool result is ever logged, annotated on a span or put in an error message
- **Timeouts**: round = 30 s of silence between two events (`Stream.timeoutOrElse` is an inactivity timeout, not the wall time of a round), question = 90 s total (`Stream.interruptWhen`), both fail with `ChatTimeoutError`
- **Context retry**: `ChatContextExceededError` is retried once with the oldest half of the history; the tool-call and decode-failure counters carry over (a question never runs more than three tools), the "Based on" sources restart
- **Voice** and **suggestion** services keep their prompts in `constant/` and extraction parsing as `make` locals
- **Tests** (`test/`): `@effect/vitest` with the test-kit in-memory `Db` (`layer(TestDbLayer)(...)`, `test/test-context.ts`); fakes live in `test/harness`

## Commands

```bash
pnpm build    # Native TypeScript 7 compilation
pnpm clear    # Remove dist/ (needed after deleting source files)
pnpm ts       # Type check src and test without emit
pnpm lint     # Oxlint (incl. local `lint-rules/` plugin)
pnpm test     # Vitest (@effect/vitest) from test/
```

## File Organization

```
src/
├── @generic/
│   ├── error/        # AiInvokeError
│   ├── interface/    # GenerateOptionsInterface and response format
│   └── utils/        # stripThinkingTags
├── chat/
│   ├── interface/    # ChatInvokerInterface
│   └── service/      # ChatInvoker port
├── finance-chat/
│   ├── constant/     # Profiles, limits, FinancePeriodSchema
│   ├── enum/         # Event, fallback reason, tool, period, role and error reason enums
│   ├── error/        # Typed chat and tool errors
│   ├── interface/    # Request, profile, tool, event and error shapes (.interface.ts, .type.ts)
│   ├── service/      # FinanceChatModel and FinanceToolset ports, FinanceChatService
│   └── utils/        # makeFinanceToolDefinition
├── suggestion/
│   ├── constant/     # Translation prompts
│   ├── interface/    # Suggestion status types
│   ├── service/      # TranslationLlmService
│   └── utils/        # containsNonLatin
└── voice/
    ├── constant/     # Audio constants, voice prompts
    ├── interface/    # AITransactionInterface, voice types
    ├── service/      # VoiceLlmService
    ├── type-guard/   # isCurrencyEnum
    └── utils/        # calculateRMS, filterTranscriptionTokens, findAccountByCurrency
test/
├── harness/          # Fake tools, scripted fake FinanceChatModel, TestClock helpers
├── test-context.ts   # TestDbLayer (test-kit in-memory Db)
└── *.test.ts         # @effect/vitest suites for the finance chat
```
