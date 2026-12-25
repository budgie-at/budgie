# @budgie/ai

Pure TypeScript AI package — no React dependencies. Provides translation and voice extraction services.

## Architecture

- **Chat model**: Qwen3.5 2B Q4_K_M — translation, extraction, categorization
- **Embeddings** moved to `packages/categorization` (`EmbeddingService`, `EmbeddingSuggestionService`); this package no longer owns them
- **Finance chat** moved to `packages/finance-chat` (`@budgie/finance-chat`)

`ChatInvoker` is a port: `Context.Service` key without a layer. The app provides it from its llama.rn services. `ChatInvoker` methods fail with `AiInvokeError`.

## Key Patterns

- **Effect services**: `TranslationLlmService` and `VoiceLlmService` are `Context.Service` classes with `static layer`; `make` resolves the ports and methods keep `R = Db`. No `throw`; validation is Effect Schema only
- **Voice** and **suggestion** services keep their prompts in `constant/` and extraction parsing as `make` locals
- **Tests** (`test/`): `@effect/vitest` with the test-kit in-memory `Db` (`layer(TestDbLayer)(...)`, `test/test-context.ts`)

## Commands

```bash
bun run build    # Native TypeScript 7 compilation
bun run clear    # Remove dist/ (needed after deleting source files)
bun run ts       # Type check src and test without emit
bun run lint     # Oxlint (incl. local `lint-rules/` plugin)
bun run test     # bun test (@effect/vitest) from test/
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
├── suggestion/
│   ├── constant/     # Translation prompts
│   ├── interface/    # Suggestion status types
│   └── service/      # TranslationLlmService
└── voice/
    ├── constant/     # Audio constants, voice prompts
    ├── interface/    # AITransactionInterface, voice types
    ├── service/      # VoiceLlmService
    ├── type-guard/   # isCurrencyEnum
    └── utils/        # calculateRMS, filterTranscriptionTokens, findAccountByCurrency
test/
├── test-context.ts   # TestDbLayer (test-kit in-memory Db)
└── *.test.ts         # @effect/vitest suites
```
