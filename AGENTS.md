# CLAUDE.md

Budgie is an offline-first mobile expenses tracker. The production monorepo contains app, contracts, ai, landing, sync, cloud-sync, budget, market, ledger, recurring, rules, categorization, import-export, consolidation, and amount-input packages.

## Commands

```bash
# Setup
bun install                              # Always run first

# Build
bun run build                                # Build all packages
bun run build:force                          # Build without cache

# Validation (run in this order)
bun run format                               # Oxfmt (run first - may modify files)
bun run ts                                   # TypeScript check
bun run lint                                 # bun lint with the local `lint-rules/` plugin, then the Effect rules (effect-tsgo tsrs) (skip during debug sessions)
bun run deadcode                             # Knip dead code detection (CI)
bun run cpd                                  # Code duplication check (CI)

# Once per change, on its final version (never between council or polish rounds):
# During debug sessions (when user says "skip lint"), only run: bun run ts
# Otherwise run:
bun run format && bun run ts && bun run lint

# Utilities
bun run deps:check                           # Check dependency versions
bun run deps:dedupe                          # Deduplicate dependencies
```

## Agent Orchestration And Token Economy

These rules are vital and apply to every AI agent and orchestrator working in this repo:

- The main/orchestrating agent is the brains: it plans, analyzes, decides, and reviews. It must NOT burn its own context on mechanical execution.
- All execution work (file edits, migrations, repetitive refactors, running validation, log digging, CI forensics) is delegated to subagents.
- Pick the CHEAPEST capable model per subagent task: haiku-tier for mechanical/repetitive edits and searches, sonnet-tier for routine implementation, opus-tier ONLY for design-sensitive or architecturally hard work. Never default everything to the top model.
- Set the LOWEST effort level that fits the task; raise effort only for verification/judging stages where correctness is critical.
- Subagent prompts must be self-contained (paths, rules, constraints, validation steps) so no round-trips are wasted.
- Do not spawn a top-tier agent for work a cheaper one can verify; prefer cheap execution + targeted verification over expensive single-shot runs.
- **Effect is mandatory for all logic.** Every agent and subagent MUST load the `effect` skill (`.agents/skills/effect/SKILL.md`, alongside the official `effect-ts` skill) before writing or reviewing any logic, and subagent prompts must say so. All new effectful code is Effect; no Promise/`async` logic outside the runtime edges.
- For codebase/architecture questions and cross-cutting sweeps that must not miss a reference (renames, model swaps, copy updates across packages and locales), use the `graphify` skill (`/graphify .`) to build or refresh the project knowledge graph and query it instead of burning tokens on repeated broad greps; confirm results with targeted grep. Keep `graphify-out/` uncommitted.

## Git Commits And Pull Requests

### Commit Message And PR Title Format

Use Conventional Commits for commit messages and PR titles:

```text
type(scope): short description
```

For repo-wide changes where no single package owns the change, omit the scope:

```text
type: short description
```

Examples:

- `feat(app): add recurring transaction editor`
- `fix(contracts): correct transaction tag schema`
- `refactor(ai): simplify embedding service flow`
- `chore: migrate Claude docs to AGENTS`

### Allowed Scopes

Use the repo package scopes without the npm namespace prefix:

- `app`
- `contracts`
- `ai`
- `landing`
- `sync`
- `cloud-sync`
- `budget`
- `market`
- `ledger`
- `recurring`
- `rules`
- `categorization`
- `import-export`
- `consolidation`
- `amount-input`
- `finance-chat`

### Scope Selection Rules

1. Use the package scope when the primary product or code change belongs to one package, even if supporting docs, tests, or tooling files are also touched.
2. Omit the scope when the primary change touches multiple packages, root documentation, workspace tooling, shared agent configuration, or other repo-wide files.
3. Keep the description short, imperative, and specific to the user-visible or developer-visible outcome.
4. Prefer `refactor`, `feat`, `fix`, `chore`, `docs`, `test`, or `build` as the type.

### Pull Request Media

Attach screenshots and videos with the GitHub CLI's `--attach` flag (gh ≥ 2.99): `gh pr create`, `gh pr edit` and `gh pr comment` all accept repeatable `--attach './before.png#Alt text'` uploads. Reference the local path in the body (`![Before](./before.png)`) and `gh` swaps it for the uploaded URL; unreferenced attachments are appended. Do not push media to `media/*` or `pr-assets/*` branches or commit it to the repo, and never upload real user data (account names, balances) — fixtures only.

### Releases

Merging to `main` ships nothing: no version bump, no tag, no GitHub Release, no OTA and no landing deploy. Users get changes only from a GitHub Release (`.github/workflows/release.yml`).

1. **Only the owner releases.** The owner runs the Release PR workflow by hand (`gh workflow run release-pr.yml`), which can't tag or deploy. release-please then opens or updates the `chore: release v<version>` PR from the Conventional Commits since the last tag. Nothing else updates that PR: if `main` moved, run the workflow again before merging it. Agents never run the workflow, merge that PR or create a `v*` tag unasked.
2. **Merging that PR releases it.** The Release workflow (`release.yml`) tags `v<version>`, publishes the GitHub Release and checks that commit (lint, types, dead code, build, unit tests, AI enabled). Only when every check passes does it fast-forward the `production` branch, which Vercel deploys as the landing site, and publish the OTA to the `production` channel.
3. **The version comes from the commits.** `feat` bumps the minor version, `fix`, `perf` and `revert` the patch, `!` or `BREAKING CHANGE:` the major. With only other types merged there is nothing to release; a `Release-As: x.y.z` footer forces a version. PRs are squash-merged with their title and description as the commit message, so never start a paragraph of a description with a commit-style line (`feat(app): …`) or `BREAKING CHANGE:` unless it is meant: each one counts as a change of its own. Never hand-edit `CHANGELOG.md`, `.release-please-manifest.json` or the `version` in the root, app and landing `package.json`. The other packages have no version. `bun.lock` repeats the app and landing versions; the next `bun install` updates them, so commit that change.
4. **A check or deploy failed?** Use "Re-run failed jobs": it retries only what failed. If the landing deploy failed, first redeploy that commit in Vercel, because the job only waits for Vercel. A new run, or re-running all jobs, deploys nothing. If the commit itself is broken, merge a fix and release again. Re-running an older release fails before it deploys or publishes, so it can't replace a newer one. If the `release` job itself failed after the tag appeared, a re-run can't recover it: delete that GitHub Release and tag, put the `autorelease: pending` label back on the release PR and re-run the job.
5. **Release before you merge a native change.** An OTA reaches only store builds with the same native fingerprint, so JavaScript merged after a native change waits for the next store build.
6. **Store builds come only from a release tag:** `gh workflow run native-publish.yml --ref v<version>`. The tag must be the release that `production` points at now. **Never use `v6.209.11` or an older tag:** the run takes its workflow from the tag, and those tags carry the old one, which builds without this check. Between releases `main` still carries the last released version, so a build from `main` could reuse it for unreleased code.
7. **Rollback:** Vercel Instant Rollback for the landing site, and republish the previous update group in EAS for the app. Then release a fix. A Vercel rollback also stops new deployments from going live, so promote the fixed deployment in Vercel once it is built.

### Native Runtime Fingerprint

The `Native runtime fingerprint` check fails any PR that moves the app's Expo fingerprint (`runtimeVersion: { policy: 'fingerprint' }`), because OTA updates published after such a PR merges target a runtime no shipped binary has: a fingerprint change requires a store build via `native-publish.yml` before OTA resumes, and the `native-change-acknowledged` label is how you acknowledge that and let the PR through.

### Pull requests do not compile native code

From mobile-ci **v3.0.0** a pull request never runs `pod install` or `xcodebuild`
when a base binary exists for its native key. `pr.yml`'s e2e job, the
`media-smoke` lane and `store-screenshots.yml` all plan first on the Linux pool
`trf-linux-amd64-2x4`: they compute the native key, fetch the base published at
`ghcr.io/budgie-at/budgie/e2e-base`, repack this commit's JavaScript into it, and
hand the result to the e2e suite, which drives simulators leased from the Mac
Studio simlock farm from a Linux runner. No Mac runner slot is claimed. A Mac build happens only for
a key nothing has published a base for.

Android runs only on a pull request with the `android-e2e` label
(`.github/workflows/android-e2e.yml`), because the farm fits one Android suite at
a time. Add the label once the pull request is otherwise ready to merge (iOS
green, reviews done), and merge an app change only after it passes; every push
after the label runs it again. It is not part of `Required CI`, so check it
yourself. It follows the same path as iOS: the job repacks the
published Android base (`arm64-v8a`, the ABI of the farm's emulators) and runs
the same suite with `E2E_PLATFORM=android` against emulators leased from the
same farm. A missing Android base is built by Gradle on the Linux pool, never on
a Mac. Tests that drive an iOS-only surface carry `platforms: ['ios']`.

Farm jobs queue so that overlapping runs do not split the farm into runs of one
or two devices. The queue is `e2e-concurrency-group`, which holds the farm for the
suite job only; a `concurrency` group on the calling job would also hold it while
the app is planned and repacked. Only `store-screenshots` queues its whole call; one
call never sets both. iOS has two queues, picked by the parity of the run number
(`ios-farm-lane`), because the farm usually has room for a second iOS suite;
`media-smoke` and the iOS store capture share the first one. Android has one queue
for its suite and its store capture, because other users of the farm rarely leave
room for a second Android run. The suite then waits up to 20 minutes in the farm's
own queue and starts with the devices it has 5 minutes after the first one
(`leaseFirst` in `e2e/support/config.ts`). The time limits leave room for a run that gets only one
device: about two hours for the iOS suite. Keep the workers of all queues, and of both
store capture devices, within what the farm runs at once for all repos (20 iOS, 10
Android): mobile-ci lowers them to the free devices only for store captures.

`.github/workflows/ios-native-cache.yml` is the warm-up that publishes both bases.
It runs on a push to `main` touching `packages/app/**`, the lockfile or the
workspace manifests, and it can be dispatched with `force-base: true` for the two
things a fingerprint cannot see: a native change inside an ignored path, and a
value compiled into the binary that was rotated.

Three rules hold this together, and breaking any one of them silently makes every
pull request build natively again (or, worse, test the wrong binary):

- **`fingerprint-env` is one address.** `pr.yml`, `android-e2e.yml`, `media-smoke.yml`,
  `store-screenshots.yml` and `ios-native-cache.yml` pass byte-identical
  `APP_VARIANT=e2e` + `EXPO_PUBLIC_AI_DISABLE=true` +
  `EXPO_PUBLIC_LOGGING_DISABLE=true`. A single differing byte and the warm-up
  publishes under a key nobody looks up.
- **`fingerprint-env`, `repack-env` and `build-env` are the same set per lane.**
  `app.config.js` branches on all three variables, so the key must see exactly
  what the build and the re-bundle see. `ios-e2e-ai-build.yml` is the deliberate
  exception: it builds the AI-enabled app, whose `llama.rn` and
  `react-native-audio-api` config plugins are real native surface, so it passes
  its own set without `EXPO_PUBLIC_AI_DISABLE` and gets its own native key.
- **`packages/app/fingerprint.config.js` is the correctness boundary**, and it is
  the only file the key hashes - there is no `.fingerprintignore`. Every entry in
  `ignorePaths` promises that path cannot change the native binary; when that
  promise breaks, dispatch the warm-up with `force-base: true`.

## Structure

```
packages/
├── app/                # React Native (Expo 58) - main mobile app
├── ai/                 # Pure TypeScript AI/LLM services
├── budget/             # Budget domain logic
├── market/             # Exchange rates, market data, base valuation
├── ledger/             # Transactions, transfers, imports, account balances
├── recurring/          # Recurring charge detection and calendar projection
├── rules/              # Rules engine: matching, application, transfer conversion
├── categorization/     # Embeddings, category and tag suggestions, categorize inbox
├── import-export/      # CSV import and export of transactions
├── consolidation/      # Transaction consolidation
├── amount-input/       # Budgie-free auto-fitting amount input/display UI kit (future @rnw-community package)
├── contracts/          # Shared TypeScript schemas, types, repositories
├── landing/            # Next.js 16 marketing site
├── cloud-sync/         # iCloud sync: record mapping, upload, apply, household sharing, sync engine
├── finance-chat/       # On-device finance chat engine, tools, and conversation state
├── finance-engine/     # Portable C++17 finance tools shared by the app and offline training
└── sync/          # Bank integration package
```

## Package-Specific Instructions

Before changing `packages/landing` SEO pages, blog articles, feature pages, pillar hubs, legal pages, metadata helpers, JSON-LD, sitemap entries, or Lingui catalogs, read `packages/landing/AGENTS.md` and its referenced `packages/landing/docs/seo-pages.md` / `packages/landing/docs/lingui-rsc.md`. Landing SEO routes use explicit TSX composition, page-owned sibling `metadata.ts` sidecars, Lingui-safe RSC setup, and SSG-safe metadata by default.

## Architecture Layers

1. **API** - External service calls (Effect `HttpClient`)
2. **Repository** - Database operations (Drizzle ORM)
3. **Service** - Business logic orchestration
4. **Task** - Background jobs (`.task.ts` suffix)

## Critical Rules

1. **No `any` type** - Everything properly typed
2. **No type assertions** - Never use `as Type`, `@ts-ignore`, `@ts-expect-error` (`as const` is allowed — it's a const assertion, not a type assertion)
3. **No comments** - Self-documenting code with clear names
4. **Never disable ESLint without approval** - NEVER add `eslint-disable` comments without explicit user approval
5. **Single const declarations, no throwaway derived consts** - Each variable gets its own `const` declaration. Do not create a derived `const` that is used only once when inlining it is equally readable, such as `const queryDependencies = [...]` passed immediately into one call. Keep named locals when they are required for hook ordering, type narrowing, repeated use, JSX prop extraction, or genuinely clearer nontrivial logic.
6. **Use `emptyFn` for no-op callbacks** - Use `emptyFn` from `@rnw-community/shared` instead of `() => void 0`
7. **No IIFEs** - Use `.catch(handleError)` or `.then(onSuccess, onError)` instead of `void (async () => {})()`
8. **Use `getErrorMessage`** - Use `getErrorMessage(e)` from `@rnw-community/shared` instead of `e instanceof Error ? e.message : String(e)`
9. **One component per file/folder** - Each top-level component lives in its own file inside its own folder. Lazy wrappers (`const Foo = lazy(() => import('...'))`) count as components — extract them to their own file so the dynamic-import boundary is a real code-split point and the file has exactly one default-shaped export.
10. **Shared constants in `/constant` folder** - Constants shared by 2+ files go in the module's `constant/` folder, not alongside components. This includes Effect Schemas and their `Type` aliases used by forms. A constant with one consumer stays in that file (rule 52). A modal context file may export its Provider, and Expo Router screen options may be inlined in the layout through a shared options factory.
11. **Use `t` macro for string props** - Use `t\`text\``from`@lingui/react/macro`for string props (like`content={t\`Cancel\`}`), `<Trans>` only for direct JSX text children
12. **No abbreviated variable names** - Use full descriptive names (`category` not `cat`, `transaction` not `tx`, `account` not `acc`)
13. **No complex logic in JSX props** - Extract ternaries/logical operators to variables before JSX
14. **Utility functions in `/utils` folder** - Extract **reusable** functions to module's `utils/` folder (always `utils/`, never `util/`; enforced by `budgie/utils-folder`, whose `allow` list of legacy `util/` folders may only shrink) with `.util.ts` suffix. Single-consumer helpers don't qualify (see rule 38 + rule 52), except a branching helper used by a component: rule 62 keeps it out of the component file, so it stays in `utils/`.
15. **Pick minimal interface properties** - Use `Pick<EntityInterface, 'prop'>` when only specific properties are needed
16. **No redundant wrapper functions** - Don't create functions that only delegate to another function without adding logic. If a lint rule prevents inline callbacks, the wrapper is acceptable
17. **Use microunits utility functions** - Use `convertFromMicroUnits()` and `convertToMicroUnits()` for amount conversion instead of manual `/ PRECISION` or `* PRECISION`
18. **Spread syntax for optional params** - Use `...(isPositiveNumber(x) && { x })` instead of `x: isPositiveNumber(x) ? x : undefined` with eslint-disable
19. **Interfaces and types in separate files** - Never define interfaces or type aliases inline above classes, hooks, components, services, or repositories. Put them in the module's `/interface` folder with the proper `.interface.ts` or `.type.ts` suffix. **Exception — React component props:** a component's props type is named exactly `Props` (no `*Interface` suffix) and declared inline in the component file. A named `*PropsInterface` in `/interface` is allowed **only** when the same props shape is consumed by 2+ components (single-consumer = inline, per rule 51). A `*PropsInterface` imported by exactly one component is prohibited — inline it as `interface Props`.
20. **Type guards in separate files** - Type guards go in `/type-guard` folder with `.type-guard.ts` suffix
21. **Group useWatch calls together** - In React components, keep all `useWatch` calls together near other hooks, not scattered throughout the component
22. **Effectful code is Effect; services are `make` services.** Anything with IO, state, concurrency, time or failure returns an `Effect`. Every service and repository is `export class X extends Context.Service<X>()('@budgie/<pkg>/X', { make: Effect.gen(function* () { const dep = yield* Dep; return { m: Effect.fn('X.m')(...) }; }) }) { static readonly layer = Layer.effect(X, X.make).pipe(Layer.provide([Dep.layer])); }`. No constructors, no `this`: dependencies are resolved once at the top of `make`, helpers and state are `make` locals, and the returned object is the service shape. `Db` stays a per-call requirement and is never captured. Callers use only the tag (`yield* X`, `Effect.flatMap(X, x => ...)`, never `X.use`). Ports without an implementation (`Db`, native invokers) are layer-less tags. Pure code (math, parsers, mappers, SQL/predicate builders) stays plain TypeScript with no tag. Test harness classes in `tests/test-kit` are exempt.
23. **One utility per file** - Each utility function should be in its own file with `.util.ts` suffix, don't combine multiple utilities
24. **Re-export from package index** - Don't create intermediate export files (like `erste.ts`), re-export directly from `index.ts`
25. **Class method ordering** - Public methods come before private methods in class definitions
26. **Always brace control-flow bodies** - Every `if`, `else`, `for`, `while`, and `do` body must be wrapped in `{ }`, even for single statements. Enforced by Oxlint `curly: ["error", "all"]` and `nonblock-statement-body-position: ['error', 'below']`.
27. **No component tests; app hosts a small node test tier.** Domain packages (`recurring`, `categorization`, `import-export`, `rules`, `market`, `ledger`, `budget`, `consolidation`, `sync`, `cloud-sync`, `contracts`, `ai`, `finance-chat`) MAY host colocated `test/` suites using `@effect/vitest` + `tests/test-kit`, excluded from the package build; `app` MAY host a colocated `packages/app/test/` suite (`@effect/vitest`, node environment, no React Native renderer, run by `bun run test`) for atoms, services and pure logic only, never component rendering; `amount-input` MAY host colocated `src/**/*.spec.ts` `bun test` suites (node environment, plain `it`, rnw-community layout) for its pure utilities only, never component rendering; `landing` hosts no tests. Verification at the code level is done via `bun run ts`, `bun run lint`, `bun run deadcode`, `bun run cpd`, manual testing, and — for SQL — `EXPLAIN QUERY PLAN` plus the bench harness under `packages/app/scripts/`. E2E coverage lives in `e2e/` (tester-army e2e on the simlock farm; its fixtures and seed scripts in `tests/app-tests/`). Cross-package scenario suites, real-backup checks and money-safety invariants live in `tests/sync-tests/`, `tests/budget-tests/`, and `tests/consolidation-tests/`; domain-package suites live in `packages/<name>/test/`. Shared integration harness code belongs in `tests/test-kit/`, not in a scenario suite. Do not add test workspaces elsewhere without amending this rule. Every suite runs on `bun test`; import from `bun:test` (`@effect/vitest` for Effect tests). The C++17 checks in `packages/finance-engine/tests/` run through the package test script. The differential test enforces matching changes to `packages/finance-engine/cpp/` in the same PR whenever finance tool facts change, and editing those headers changes the native fingerprint.
28. **Enum members are `UPPER_CASE` with `UPPER_CASE` string values.** Mirror the `@budgie/contracts` convention. Example: `TRANSFER = 'TRANSFER'`. Exception: when a pre-existing serialized value (DB column, telemetry endpoint, storage key) uses a different casing, preserve the value string while moving the key to UPPER_CASE: `MODEL_ERROR = 'model-error'`. Document the exception inline.
29. **Interface fields are `readonly` by default.** Interfaces are immutable contracts. If an interface is a mutable accumulator, convert it to a class with explicit mutation methods.
30. **No re-export-only files.** Import from the canonical source. Thin indirections rot and fragment signatures. Exception: test-harness barrels under `tests/*/src/harness/index.ts` are permitted because per-scenario import-block similarity otherwise trips `bun run cpd` (jscpd 0% threshold) and the project rule against `jscpd:ignore` and `.jscpd.json` edits prevents an in-source workaround.
31. **Every manual condition is reviewed against the canonical `@rnw-community/shared` guard table.** See `Type Guards and Validation → Canonical Mapping` below.
32. **Tracing uses `Effect.fn`.** Every effectful service method is `m: Effect.fn('X.m')(function* (...) {...})` in the object returned by `make`, named after the service and method; internal hot-loop helpers are `make` locals with `Effect.fnUntraced`; a public service or repository method never uses `Effect.fnUntraced`. A method whose body is a single call (one `Db.query`, or a delegation to a dependency) is a plain arrow (`m: (a: A) => dep.m(a)`) without `Effect.fn`. Add context with `Effect.annotateCurrentSpan` or `Effect.logDebug` only when it names a real debugging handle. Never `console.*`.
33. **Do not reshape public method arguments to satisfy lint.** Never convert existing positional arguments into an object, array, tuple/rest tuple, or new interface unless explicitly requested. Prefer splitting implementation into smaller private methods when it improves design; otherwise use a narrow `@typescript-eslint/max-params` lint disable with justification.
34. **No log-only abstractions.** Do not add helpers, wrappers or constants whose only purpose is logging.
35. **Errors travel in the typed channel.** No `throw`, `try`, `new Promise`, or `.catch(emptyFn)` in `src/`. Expected failures are `Schema.TaggedError` classes in the module `/error` folder (`*.error.ts`), created only when a caller branches on them; everything else is a defect. Wrap foreign Promise/SDK/native calls with `Effect.tryPromise`/`Effect.try` at that boundary only. Recover only at edges (React, background task, boot) with `Effect.catchTag`/`catchTags`/`catch`.
36. **Update inputs derive from entity types.** Use `Partial<Pick<*CreateEntityInterface, 'fieldA' | 'fieldB'>>` — never hand-write update field shapes. Pick from `*CreateEntityInterface` (already filtered to user-settable columns), not from `*EntityInterface` (which includes auto-managed fields like id/createdAt/deletedAt).
37. **Service signatures encode invariants — no silent field-dropping.** If a method ignores or strips fields from its input before calling deeper, narrow the parameter type so dropped fields are unrepresentable. Never accept a wide input "for convenience" and quietly filter.
38. **Class boundaries: cohesion over ceremony.** One-method classes are functions in disguise — keep them as free functions. Single-consumer free functions are methods in disguise — inline as private methods of the consumer class (see rule 51 — same logic applies to constants, reducers, and type aliases). Use a class when state is held, OR multiple cohesive methods share private helpers, OR two or more consumers share the same logic. When inlining produces a long file, prefer `// eslint-disable max-lines -- approved by <human>` with rationale over premature decomposition. Lint-disable additions of this kind require explicit human approval (see rule 4).
39. **Class-owned constants are `private static readonly` fields**, not module-level. Module-level `const` is reserved for values shared by multiple classes/functions in the same file.
40. **Domain-specific shapes carry the domain prefix.** Parser state, layout types, row interfaces specific to one bank/source/feature: `Erste*`, `Monobank*`. Bank-agnostic shapes (raw native-module output, generic transaction interfaces) stay neutral. Drop legacy qualifiers (`Modern`, `Classic`) once only one variant remains.
41. **Log failures once, at the edge.** The runtime edge (`runtime.runPromise` in hooks, atoms, tasks and boot) logs the cause; services do not log their own failures.
42. **Do not create single-use utilities to appease lint.** PR review fixes should address the root design issue, not move code into one-off `.util.ts` files, one-off interfaces, or wrappers used by a single service. Keep service orchestration private, dedupe repeated batch/reducer/update flows inside the owning class, and reserve `/utils` for genuinely shared pure helpers.
43. **No module-level helpers for class-internal use.** If a free function/const is consumed only by one class in the same file, it belongs inside the class — pure helpers as `private` (or `private static`) methods, value constants as `private static readonly` fields. Module-level scope in class-owned files is reserved for imports, type-only imports, exported singleton instances, and shapes shared by 2+ top-level declarations in the file.
44. **No single-field interfaces.** If an interface or type alias has exactly one field, pass that field's value directly. `interface Options { language?: string }` → `language: string | null` parameter. Wrappers cost one indirection per consumer for no payoff and rot when fields are added.
45. **Bank-specific business logic lives behind bank-owned strategies/services.** Orchestrators compose bank services; they must not inline per-bank SQL, parsing, matching, or branch-heavy bank behavior.
46. **Magic strings that name a thing become an enum.** Subsystem names, error sources, telemetry channels, storage keys, **hook return states (`'idle' | 'recording' | ...`), and reducer action types** that are referenced by ≥2 sites — define an enum (rule 28) and use it everywhere. `'chat' | 'embedding' | 'stt'` literal unions, hook state-machine unions, and string returns from `getSomeKind()` are red flags.
47. **No mount-time `useEffect` for service start when an app provider already starts it.** App-level providers (e.g. `AiProvider` running `aiCoordinatorService.start()`) own boot ordering for singletons. Don't add per-feature hooks (`useStartFooSubsystem`, `useEnsureBar`) that re-fire `useEffect` on every consumer mount — they're idempotent noise and obscure the real boot path.
48. **No hooks that wrap a single side effect.** A hook whose entire body is one `useEffect(() => { service.x(); }, [])` is overengineering — call the service directly from the parent component's existing effect, or hoist to the provider that owns the service. Hooks earn their cost only when they encapsulate multi-call state, refs, or composed sub-hooks.
49. **i18n keyword tables use `Record<LanguageEnum, ...>` with full coverage.** Number words, currency aliases, sentence separators, parser keywords — anything language-specific must be declared as `Record<LanguageEnum, readonly string[]>` (or similar) so adding a new `LanguageEnum` member is a TypeScript error at every keyword site, not a silent gap. Build the runtime regex by flattening `Object.values(...).flat()`.
50. **Don't hardcode external resource sizes/hashes.** When validating a downloaded file, prefer the server-reported size from the download progress callback (`totalBytesExpectedToWrite`) or HTTP `Content-Length` header. Hardcoded byte counts go stale silently when the upstream resource changes; runtime values stay correct.
51. **No deferred-promise resolver-ref bridging.** Don't store `resolverRef`/`rejecterRef` (or `this.resolveX`/`this.rejectX`) to bridge a `Promise` from a `start()` to a `stop()`/`cancel()`. The pattern always demands a custom `CancelledError` and complicates cancellation. Pick one shape: (a) `start(...): void` + `stop(): Promise<TResult>` — caller awaits the stop directly; (b) `start(onResult: (result: TResult) => void): void` — caller passes a result callback. Same applies to hooks exposing a Promise from `startAndCollect`-style methods: pass the result through a callback or expose it via state, never via a stored Promise resolver. There is no exception for modals: `useModalResolver` is being replaced by callback-based modal results in #1471.
52. **Single-consumer rule covers all artifact types.** Rule 38's "single-consumer = method in disguise" applies equally to `*.util.ts`, `*.constant.ts`, `*.reducer.ts`, `/type` aliases, mapping records, and discriminated-union action interfaces. Before creating any of these, run `grep -r 'name' src/` — if exactly one importer, inline as a module-level `const` at the consumer file (for non-class consumers) or as a `private` method / `private static readonly` field (for class consumers). Domain interfaces (`/interface`) and enums (`/enum`) are excluded — they live in their own files for navigation and tooling even with one consumer. A branching util used by a component is also excluded, because rule 62 wins (see rule 14).
53. **`useEffect` cleanups read the latest callback via `useEffectEvent`, not via deps or a synced ref.** A cleanup that depends on a function returned by a custom hook, a tuple member from a context provider, or any prop reconstructed each render fires on every parent re-render — not on actual unmount. Pattern:
    ```ts
    const handleUnmount = useEffectEvent(() => resolveFromHook(...));

    useEffect(() => () => handleUnmount(), []);
    ```
    Empty deps + an Effect Event = cleanup fires only on actual unmount and calls the live callback. Effect Events may only be called from inside effects; when the latest value is read from event handlers, native callbacks, or non-React effect hooks such as `useFocusEffect`, keep a ref synced in an effect.
54. **After `await` inside `useEffect`, downstream reads come from the awaited result, not the captured closure.** Hook destructured state (`const { data } = useFoo()`) is captured at render time. By the time `await something()` resolves, `data` is stale. Thread fresh values through the resolved value, the callback parameter, or a fresh ref read — never `data.foo` from the original closure.
55. **Snapshot Typed Array buffers from native callbacks.** When a native API hands you a `Float32Array`/`Int16Array`/etc. view (`AudioBuffer.getChannelData(0)`, JNI callbacks, FFI), the underlying memory is typically reused on the next callback. Always copy via `new Float32Array(samples)` before storing — otherwise all stored chunks alias the latest buffer.
56. **Extract repeated JSX rows/items into named components, not render functions.** Composition is the default shape for UI. If a list row, card body, or repeated item has its own JSX structure, make it a real component in its own folder and keep `renderItem` / `.map()` callbacks limited to selecting that component and passing props. Inline render functions are acceptable only for trivial primitives or one-line pass-throughs with no branching.
57. **Concurrency, time and resources use Effect primitives.** `Schedule` + `Effect.retry`/`repeat`, `Effect.timeout`, `Effect.sleep`, `Semaphore`, `Latch`, `FiberMap`, `Cache`, fiber interruption and `Effect.acquireRelease`. Never `setTimeout` loops, generation counters, promise-chain mutexes, `Promise.race`, or boolean cancel flags.
58. **Repositories are services; reads are Effects.** A repository is a `make` service (rule 22) whose methods return Effects over `Db.query(db => ...)`; it holds no `db` and returns no Drizzle builders. Shared repository behaviour is a `make<X>Repository(table, columns)` factory spread into `make`, not a base class. Atomic work is `Db.transaction(effect)` from `@budgie/contracts`, never a transaction argument threaded through method signatures.
59. **Never change app behavior only to satisfy E2E tests.** E2E must exercise real product behavior, not create test-only product paths. App code may gain stable selectors or accessibility metadata only when that preserves or improves real UI semantics; otherwise fix the e2e test, fixture, or test harness. Exception: the E2E app skips the live exchange-rate sync (`exchange-rate-background.service.ts`), because live rates overwrite the fixture rates that converted-amount assertions pin. The E2E app also answers `api.enablebanking.com`, `enablebanking.com/api/aspsps`, `api.monobank.ua` and `query1.finance.yahoo.com` (security search and daily prices), `api.coingecko.com` and `data-api.binance.vision` (crypto price history), and `api.frankfurter.dev` (fiat rate history: every currency supported, no rates, so backfill jobs never overwrite the fixture rates or revalue fixture entries) with canned synthetic responses through a `fetch` wrapper installed at startup (`installE2eFakeApi` in `packages/sync/src/e2e/e2e-fake-api.ts`), so the real clients, mappers, signing and sync run with no bank or secret; every other host passes through untouched.
60. **Live database reads are atoms; writes carry no keys.** React reads of app database state are `databaseQueryAtom([Tables...], effect)` atoms (`databaseQueryFamily([Tables...], Repo, (repo, key) => repo.x(key))` when parametrised) read with `useLiveAtomValue`, listing every table the SQL reads. Drizzle builder writes are tracked by the Drizzle adapter; every raw (non-builder) write (`db.run(sql...)`, `$client.unsafe`) is wrapped in `Db.mutation({ type, tables: [...tables] }, effect)`.
61. **Component prop budget: more than 8 props is a lint error.** Enforced repo-wide by the local `budgie/max-component-props` rule loaded through Oxlint's JavaScript-plugin bridge (`lint-rules/rules/max-component-props.mjs`). It has no allow list: every component is under the budget. Prop-relay components, `isVisible` props, and boolean mode props (`isRefund`) are prohibited; use children composition, compound components sharing a context, and explicit variant components instead. Full guide with the reference implementation: [docs/component-composition.md](docs/component-composition.md).
62. **No delegate-only hooks, no logic above components.** A hook whose body is one call to another hook plus constants (strings, an enum literal, a settings key) gets inlined into its consumers and deleted. Every layer of a hook chain must add real composition (state, refs, effects, 2+ composed sources with branching); single-consumer wrapper hooks are inlined into their component unless that forces a new lint disable. Component files contain imports, the inline `Props`, and the component — free functions with branching, hooks, and inline anonymous object types above a component belong in their proper module folders or in the child component that consumes them. See [docs/component-composition.md](docs/component-composition.md).
63. **Never force-add ignored files.** If a path matches `.gitignore`, do not use `git add -f` or any equivalent override to commit it. Keep the file untracked unless the ignore rule itself is intentionally changed through normal review.
64. **Reuse the transaction predicate builders before writing a query.** `BaseTransactionFilterRepository` owns `buildFilterWhere`, `buildVisibleTransactionCondition`, `buildLedgerEntryCondition`, `buildPrimaryLedgerEntryCondition`, `buildCategorizableEntryCondition`, `buildNonDebtAccountCondition`, `buildUncategorizedEntryCondition`, `buildUntaggedCondition`, `buildCategorizableTypeCondition` and `buildAccountCondition`; `StatisticsRepository.buildExpenseAnalyticsEntryCondition` owns the analytics expense entry. A new domain predicate needs a stated reason in the PR, and claims about existing behaviour must be verified by running the real query, not by reading it.

65. **Full-screen app routes use shared screen chrome suited to their scroll model.** Use `CollapsibleChromePage` for screens designed to have a large title that collapses while scrolling. Fixed-header screens, including sticky or virtualized lists and forms or keypads, use `ScreenChromeThemeProvider`, `ScreenChromeFrame`, and the library's static `ScreenChromeHeader`; pair a scrollable screen with `ScreenChromeScrollView` or keep a virtualized list as the scroll owner and use the library's appropriate scroll and inset wiring. Keep fixed headers fixed; only collapsible large-title screens wire `useCollapsibleHeaderScroll` to their header, with the hook beneath the same screen-local `ScreenChromeThemeProvider`. Transaction details use a scrolling hero with a collapsing navigation title, navigation-bar Edit and menu actions, and an inline destructive row at the end of the content; they have no pinned actions. Use `ScreenChromeFooter` and `BottomChromeInsetProvider` for pinned form and keypad actions. Every header background that reacts to scrolling is `ScreenHeaderBackdrop`; never add a screen-specific band, scroll range or solid header fill. Use `GoBackButton` in shared headers. Do not build route headers from `PageHeader` inside `Page`. Stack routes continue to use `DEFAULT_STACK_OPTIONS` and `ScreenLayout`; modal sheets and compact utility screens use chrome appropriate to their presentation.

66. **Automatic by default; ask the user only when it is critical and undecidable.** Every feature decides and acts on its own using heuristics or AI: sync, reconciliation, repairs, categorization, imports and corrections apply automatically, with no approval prompts, review cards, "apply" buttons or confirmation steps. A user prompt is allowed only when the decision is critical (irreversible or money-moving beyond what the app can verify) and cannot be made by heuristics or AI; the PR that adds it states why. Existing prompts that break this rule are candidates for removal.
67. **Loading states never shift layout.** Wrap loading content in `LoadingContent` (`packages/app/src/@generic/component/loading-content`): the content stays mounted but invisible so the control keeps its measured size, and the spinner overlays it. Never swap content for a spinner or guess fixed label sizes; keep the accessible name stable and expose the busy state.

**"russia" and "russian" are always lowercase**, also at the start of a sentence, in every text, commit and PR, and in every translation whose script has letter case (German: "russland").

Rule 3 ("No comments") applies to every language in this repo, not just TypeScript — shell, SQL, YAML, and config included. At most one single-line header comment per file; explanations belong in the README or the PR description, not inline. Treat these as over-engineering red flags to refactor before shipping, not to ship: a config map that a naming convention would replace, parallel scripts that could share one implementation, a test larger than the code it covers, and single-consumer abstractions.

### React performance red flags

How we build fast screens: the React Compiler memoizes components, so code stays plain and declarative; live data comes from Effect atoms (`databaseQueryAtom` / `databaseQueryFamily` + `useLiveAtomValue`) read in the smallest component that renders them; effectful work runs as Effect services at the runtime edge; long lists use `BudgieLegendList` (LegendList with `recycleItems`); motion and scroll-driven UI run on the UI thread with Reanimated; images use `expo-image`. Review a diff against these tables before adding state, effects, props or a list. The Rule column cites a numbered rule only where it directly covers the row; `—` means the row itself is the rule. Keep `useWatch` calls together (rule 21) and loading content mounted at its measured size (rule 67). Verify suspected render churn with the React DevTools Profiler in a Metro dev build; never ship instrumentation.

#### State and effects

| Red flag                                              | Do instead                                                                                                               | Rule       |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ---------- |
| State mirrors props or other state                    | Derive during render; let React Compiler memoize                                                                         | —          |
| Effects filter or sort lists into state               | Derive the list during render                                                                                            | —          |
| Effects fetch, subscribe to, or read the database     | Use `databaseQueryAtom` / `databaseQueryFamily` + `useLiveAtomValue`; run service Effects at runtime edges               | 22, 35, 60 |
| Effects synchronize state or chain setters            | Keep one source of truth; use event handlers or a reducer for related transitions                                        | —          |
| Scroll or repeated layout callbacks set state         | Use Reanimated shared values and animated styles on the UI thread; retain measurements that genuinely drive React layout | —          |
| Effects respond to taps or other events               | Perform the action in the event handler                                                                                  | 48         |
| Cleanup depends on a recreated callback               | Read the latest callback with `useEffectEvent`; non-React callbacks use an effect-synced ref                             | 53         |
| Reads after `await` use captured state                | Read the awaited result, callback argument, or fresh ref                                                                 | 54         |
| List rows own repeated subscriptions or derived state | Lift shared reads and derive row props; retain genuine row interaction state                                             | 60         |
| Unprofiled `useCallback`, `useMemo`, or `React.memo`  | Let React Compiler handle memoization; preserve identity where an external API requires it                               | —          |
| An effect is empty or only sets derived state         | Delete it and derive during render; put event-driven updates in handlers                                                 | 48         |
| Effect dependencies contain fresh objects or arrays   | Depend on primitive inputs or construct the value inside the effect                                                      | —          |
| State holds a value never rendered                    | Use a ref for imperative bookkeeping                                                                                     | —          |
| Booleans encode mutually exclusive states             | Use an enum and a reducer with explicit transitions                                                                      | 46         |
| Timers or intervals live in effects                   | Use Effect `Schedule` / `Effect.sleep` with scoped fibers                                                                | 22, 57     |
| Manual cancellation flags guard async results         | Use fiber interruption and scoped resource cleanup                                                                       | 35, 57     |
| Mount effects start provider-owned services           | Let the provider own startup; inline delegate-only hooks                                                                 | 47, 48, 62 |

#### Rendering

| Red flag                                                                        | Do instead                                                                                             | Rule   |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------ |
| A component is declared inside another component or hook                        | Give it its own file; inner components remount and lose state every render                             | 9, 56  |
| `renderItem` or `.map()` builds JSX inline with closures per row                | Module-level `keyExtractor`; `renderItem` only selects the row component and passes ids and primitives | 56     |
| Rows receive whole entities or wide objects                                     | `Pick` the fields the row renders so unchanged rows keep equal props across live-query refreshes       | 15     |
| `key={index}` or keys built from changing values                                | Stable entity ids                                                                                      | —      |
| Screen-level state that only one leaf reads (search text, toggles, form values) | Colocate the state in the leaf; read `useWatch` in the smallest component                              | 21     |
| One wide atom or context read by many components                                | Split atoms, use a family per key, keep context values stable, read at the leaf                        | 60     |
| Expensive sorting, grouping or currency conversion in render                    | Do it in the query or atom; reuse hoisted `Intl` formatters instead of creating them per row           | 60     |
| Typing or filtering blocks the UI while a large list re-renders                 | `useDeferredValue` or `startTransition` for the non-urgent update                                      | —      |
| Prop relay through several components, boolean mode props                       | Composition, compound components, explicit variants                                                    | 61, 62 |
| `console.*` in render or hot paths                                              | Remove; log once at the edge through the logger layer                                                  | 32, 41 |

#### Lists

| Red flag                                                                | Do instead                                                                 | Rule |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------- | ---- |
| `ScrollView` + `.map()` over unbounded or growing data                  | `BudgieLegendList` (or the screen-chrome list wrapper) with `recycleItems` | 65   |
| Recycled rows keep local state, refs or animations from a previous item | Derive row state from the item, or reset it by key; prefer stateless rows  | —    |
| Rows of different shapes share one recycle pool                         | Provide the list's item-type callback so recycling reuses matching rows    | —    |
| Each row subscribes to its own atom or query                            | One list query; pass row data down                                         | 60   |
| Sticky headers or totals recomputed per row                             | Precompute section data once in the query or list builder                  | 60   |

#### Animation and media

| Red flag                                                                               | Do instead                                                               | Rule |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ---- |
| React Native `Animated` on the JS driver, or `setState`-driven animation               | Reanimated shared values, `useAnimatedStyle`, `useAnimatedScrollHandler` | —    |
| Non-worklet calls inside worklets (`isDefined`, formatters, closures over React state) | Compute guarded values outside the worklet and capture primitives        | 31   |
| `runOnJS` / `scheduleOnRN` on every frame                                              | Cross to JS only when a threshold changes                                | —    |
| Layout animated by changing height every frame                                         | Animate transform and opacity; keep layout stable while scrolling        | —    |
| Motion ignores Reduce Motion                                                           | Check reduced motion and fall back to instant or opacity-only changes    | —    |
| React Native `Image` for remote or large images, or images without a fixed size        | `expo-image` with explicit size and caching                              | —    |

### Money Safety

- Every data migration added after the `_baseline` migration must pass `tests/sync-tests/src/scenarios/database/data-migration-money-impact.test.ts`; a migration that moves ledger money needs an explicit allowlist entry added there with its reason, never a relaxed assertion.
- `tests/sync-tests` and `tests/consolidation-tests` assert after every test that stored `account_balances` equal `getLedgerBalances`; fix the production path or the seed, never the check.

### Naming Conventions

| Type        | Convention               | Example                   |
| ----------- | ------------------------ | ------------------------- |
| Interface   | `*Interface` suffix      | `AccountFilterInterface`  |
| React props | exactly `Props`, inline  | `interface Props { ... }` |
| Enum        | `*Enum` suffix           | `AccountTypeEnum`         |
| Function    | module prefix            | `exchangeRatesFetchApi`   |
| Class       | PascalCase               | `AccountRepository`       |
| File        | kebab-case + type suffix | `account.service.ts`      |

> **React props naming (overrides the `*Interface` suffix rule):** a component's props type is always named `Props` and declared inline. Never name it `*PropsInterface` for a single component. Promote to a shared `*PropsInterface` in `/interface` only when 2+ components consume the same shape (see rule 19 + rule 51).

### Type Guards and Validation

**`@rnw-community/shared` is MANDATORY for every package — use it to the max.** Docs: <https://www.npmjs.com/package/@rnw-community/shared> · source: <https://github.com/rnw-community/rnw-community/tree/master/packages/shared>. No package-level guideline may forbid or weaken this rule; if one appears to, it is wrong — fix the doc, not the code. The only scoped exception is reanimated worklet bodies (no non-worklet function calls inside `useAnimatedStyle`/`useAnimatedProps`/`useAnimatedScrollHandler`; compute guarded values outside and capture).

**Prefer existing validators before writing manual checks.** Every package, including `landing`, must use `@rnw-community/shared` guards for common TypeScript checks before hand-writing nullish, type, length, or positive-number conditions. If a package or domain already has a validator/type guard for a shape, reuse it instead of duplicating the condition. If a needed primitive does not exist in `@rnw-community/shared`, extend that package rather than creating a local helper.

- `isDefined(x)` instead of `x !== null && x !== undefined` or `x !== null`
- `isNumber(x)` instead of `typeof x === 'number'`
- `isString(x)` instead of `typeof x === 'string'`
- `isNotEmptyArray(x)` instead of `Array.isArray(x) && x.length > 0`
- `isEmptyArray(x)` instead of `x.length === 0`
- `isNotEmptyString(x)` instead of `typeof x === 'string' && x.length > 0`
- `isPositiveNumber(x)` instead of `typeof x === 'number' && x > 0` or `x > 0`

Custom type guards are for domain-specific shapes only, such as repository rows, native module payloads, or bank/provider-specific objects. Do not create a custom guard just to wrap a shared primitive guard or a simple null/type/length check.

**Use `isDefined` for ref checks too:**

```typescript
// Good
if (isDefined(timerRef.current)) {
    clearTimeout(timerRef.current);
}

// Bad
if (timerRef.current !== null) {
    clearTimeout(timerRef.current);
}
```

**Prefer `.filter(isDefined)` over manual type guard filters:**

```typescript
// Good
items.map(transform).filter(isDefined);

// Bad
items.map(transform).filter((item): item is ItemType => item !== null);
```

**Only use `.filter(isDefined)` when nulls are possible:**

```typescript
// Good - when transform can return null
items.map(item => item.optionalField).filter(isDefined);

// Bad - unnecessary filter when array type doesn't allow null
const numbers: number[] = [1, 2, 3];
numbers.filter(isDefined); // Unnecessary, array can't have nulls
```

**Use Effect Schema for complex external data validation.** Validate unknown external input at the boundary, then pass typed values inward. This includes API request bodies, webhook payloads, bank/provider responses, AI service responses, persisted JSON migrations, and other untrusted object payloads. Prefer an existing shared/domain schema before creating a new one.

```typescript
// Good - Effect Schema
const ItemSchema = Schema.Struct({ id: Schema.Number, name: Schema.String });
const item = yield * Schema.decodeUnknownEffect(ItemSchema)(data);

// Bad - manual type guard
const isItem = (x: unknown): x is Item => typeof x === 'object' && x !== null && 'id' in x && typeof x.id === 'number';
```

**Form schemas belong in `/constant` folder:**

```typescript
// Good - schema in constant file
// src/transaction/constant/convert-to-transfer-schema.constant.ts
export const ConvertToTransferSchema = Schema.Struct({
    accountId: Schema.Number.check(Schema.isGreaterThan(0))
});
export type ConvertToTransferFormValues = typeof ConvertToTransferSchema.Type;

// Then import in component
import { ConvertToTransferFormValues, ConvertToTransferSchema } from '../../constant/convert-to-transfer-schema.constant';

// Bad - schema defined inline in component
const ConvertToTransferSchema = Schema.Struct({ accountId: Schema.Number });
type ConvertToTransferFormValues = typeof ConvertToTransferSchema.Type;
```

For simple null/undefined checks on functions, prefer optional chaining: `callback?.(value)`

**Check object property values, not just object existence:**

```typescript
// Good - check if date range has actual values before using
const hasDateRange = isDefined(filters.date) && (isDefined(filters.date.from) || isDefined(filters.date.to));
if (hasDateRange) {
    conditions.push(this.buildDateCondition(filters.date));
}

// Bad - object exists but may have all null properties
if (isDefined(filters.date)) {
    conditions.push(this.buildDateCondition(filters.date)); // Returns undefined if both from/to are null!
}
```

**Microunits conversion:**

```typescript
// Good - use utility functions
import { convertFromMicroUnits, convertToMicroUnits } from '@budgie/contracts';
const displayAmount = convertFromMicroUnits(pattern.averageAmount);
const microAmount = convertToMicroUnits(userInputAmount);

// Bad - manual arithmetic with PRECISION
import { PRECISION } from '@budgie/contracts';
const displayAmount = pattern.averageAmount / PRECISION;
const microAmount = Math.round(userInputAmount * PRECISION);
```

**Optional params with spread syntax:**

```typescript
// Good - spread syntax (no eslint-disable needed)
const params = {
    type,
    accountId,
    ...(isPositiveNumber(amount) && { amount }),
    ...(isPositiveNumber(categoryId) && { categoryId })
};

// Bad - ternary with undefined requires eslint-disable
const params = {
    type,
    accountId,
    amount: isPositiveNumber(amount) ? amount : undefined, // eslint-disable-line no-undefined
    categoryId: isPositiveNumber(categoryId) ? categoryId : undefined // eslint-disable-line no-undefined
};
```

**Contracts package file organization:**

```
transaction/
├── interface/
│   ├── pattern-row.interface.ts         # Repository-specific interfaces
│   ├── valid-pattern-row.interface.ts
│   └── transaction-pattern-query.interface.ts
├── type-guard/
│   └── is-valid-pattern-row.type-guard.ts  # Type guards in separate folder
└── repository/
    └── transaction-pattern.repository.ts   # Clean repository, imports from above
```

### Canonical Mapping (Mandatory)

| Manual pattern                                                     | Required guard         | Lint            |
| ------------------------------------------------------------------ | ---------------------- | --------------- |
| `x === null`, `x === undefined`, `x === null \|\| x === undefined` | `!isDefined(x)`        | ✓               |
| `x !== null`, `x !== undefined`, both combined                     | `isDefined(x)`         | ✓               |
| `typeof x === 'number'`                                            | `isNumber(x)`          | —               |
| `typeof x === 'string'`                                            | `isString(x)`          | —               |
| `Array.isArray(x) && x.length > 0`                                 | `isNotEmptyArray(x)`   | ✓ (length case) |
| `x.length === 0` on array                                          | `isEmptyArray(x)`      | ✓               |
| `typeof x === 'string' && x.length > 0`, `x !== ''`                | `isNotEmptyString(x)`  | ✓ (length case) |
| `x === ''`, `x.length === 0` on string                             | `!isNotEmptyString(x)` | ✓               |
| `typeof x === 'number' && x > 0`, `x > 0` on number                | `isPositiveNumber(x)`  | —               |

The "Lint" column marks rows enforced by `no-restricted-syntax` by the `budgie/shared-guards` rule (`lint-rules/rules/shared-guards.mjs`; `error` in app and effectful code). Un-linted rows must be caught at code review.

**Gotcha:** `isEmptyString` in `@rnw-community/shared` has type predicate `value is string` — when used as an early-return guard on a string-typed local, it narrows the else branch to `never` and breaks downstream code. Use `!isNotEmptyString(x)` instead.

### i18n (Lingui) Usage

> Full i18n workflow, sync rules, and catalog conflict resolution: see [docs/i18n.md](docs/i18n.md).

**Use `t` macro for string props, `<Trans>` for JSX text children:**

```typescript
// Good - t macro for string props
<Button content={t`Cancel`} />
<PageHeader title={t`Edit Expense`} />
<Toast text1={t`Conversion failed`} />

// Good - Trans for direct JSX text children
<Text><Trans>Select the destination account</Trans></Text>
<FormSheetHeader><Trans>Convert to Transfer</Trans></FormSheetHeader>

// Bad - Trans for string props (renders ReactNode, not string)
<Button content={<Trans>Cancel</Trans>} />  // Wrong!
```

**Conditional i18n text:**

```typescript
// Good - extract to variable first
const accountLabel = isExpense ? t`Select destination account` : t`Select source account`;
<SimpleHorizontalCell title={accountLabel} />

// Good - conditional Trans in JSX children
<Text>
    {isExpense ? (
        <Trans>Select the destination account for this transfer.</Trans>
    ) : (
        <Trans>Select the source account for this transfer.</Trans>
    )}
</Text>
```

**i18n file structure:**
Both `.po` (source) and `.ts` (compiled) files are required and must be committed:

- `.po` files - source translations, editable by translators
- `.ts` files - compiled messages, generated by `bun run i18n:sync`, required at runtime

After modifying user-facing text, run `bun run i18n:sync` and commit both file types.

**Adding missing translations:**

1. Run `bun run i18n:sync` to see which locales have missing translations
2. Open `.po` files for each locale (de, es, fr, uk) and find entries with empty `msgstr ""`
3. Add translations for each missing entry
4. Run `bun run i18n:sync` again to compile the `.ts` files
5. Commit both `.po` and `.ts` files

## Effect

All effectful logic runs on **Effect v4** (`effect`, pinned exactly). Reference: `https://github.com/Effect-TS/effect/blob/main/LLMS.md` and the installed `node_modules/effect/dist/*.d.ts`, which are authoritative for API names. Rules 22, 32, 35, 41, 57, 58 and 60 are the binding summary.

**Binding:** load the `effect` skill first (it points at `node_modules/effect/AGENTS.md` and `ai-docs`, the official `effect-ts` skill's source of truth). All new logic is Effect: no `async`/`await`, `try`/`throw`, `new Promise`, `setTimeout` loops, or `useEffect` fetches with cancelled flags anywhere except the edges (`appRuntime.runPromise`/`runFork` in hooks, tasks and boot; `Effect.runPromise` in Next.js route edges). Tests are `@effect/vitest` `it.effect` (see below).

```ts
import { Db, TransactionRepository } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

export class RefundExceedsExpenseError extends Schema.TaggedError<RefundExceedsExpenseError>()('RefundExceedsExpenseError', {
    transactionId: Schema.Number
}) {}

export class RefundService extends Context.Service<RefundService>()('@budgie/app/RefundService', {
    make: Effect.gen(function* () {
        const transactionRepository = yield* TransactionRepository;

        return {
            apply: Effect.fn('RefundService.apply')(function* (transactionId: number, amount: number) {
                const expense = yield* transactionRepository.findById(transactionId);

                if (amount > expense.amount) {
                    return yield* new RefundExceedsExpenseError({ transactionId });
                }

                return yield* Db.transaction(transactionRepository.createRefund(transactionId, amount));
            })
        };
    })
}) {
    static readonly layer = Layer.effect(RefundService, RefundService.make).pipe(Layer.provide(TransactionRepository.layer));
}
```

- **Lint guards.** `zod`, `ky` and `drizzle-zod` imports are banned repo-wide. In effectful non-UI code (contracts, sync, consolidation, budget, ai, and app `service` and `.task.ts` files) `try`, `throw` and `new Promise` are lint errors: use Effect. `max-lines-per-function` and `max-statements` are off for `*.service.ts`, `*.repository.ts`, `*.layer.ts` and the `make-*` service factories, because they would measure the whole `make` recipe; `complexity`, `max-depth` and `max-nested-callbacks` still apply. Split a service only along a cohesive seam (reads vs writes, import vs sync), never to shrink line counts. Effect diagnostics run inside `bun run lint`: `tsconfig.effect-rules.json` lists the rules of the `@effect/tsgo` `strict` preset and the `unstable` Effect modules the repo uses on purpose (`allowedUnstableApis`). A tsconfig with its own `plugins` loses these rules, so `packages/landing` is checked through `tsconfig.effect.json`.
- **Import by subpath.** `import * as Effect from 'effect/Effect'`, never the `effect` barrel (lint-enforced). Metro does not tree-shake, and the barrel adds about 1.1 MB of Hermes bytecode.
- **Keep the code minimal.** Pure code stays plain. Do not wrap a pure function in `Effect.sync`, give pure code a tag, or add a service interface file; the object returned by `make` is the contract. Layers are static values (never getters), so each service is built once per runtime. Register in `appServicesLayer` every layer the app runtime or a test runtime resolves directly (hooks, atoms, tasks, boot, `tests/*`); a service only other services consume is built through its consumers' own `.layer`, which provide its raw `X.layer` static.
- **Database.** `Db.query(db => builder)` for executed queries, `Db.transaction(effect)` for atomic work. Nested `Db.transaction` calls reuse the outer transaction.
- **Validation.** Effect `Schema` only (`Schema.decodeUnknownEffect` at boundaries; `Schema.toStandardSchemaV1` for form resolvers). Drizzle row types come from `typeof Table.$inferSelect` / `$inferInsert`.
- **HTTP.** `HttpClient` from `effect/http` with `Schedule` retries and `Effect.timeout`.
- **Running.** Only edges run effects: the app `ManagedRuntime` (`runtime.runPromise`) in hooks, atoms, background tasks and boot, `Effect.runPromise` in Next.js route edges, `it.effect` in `tests/*`. No `Effect.runPromise`/`runSync` inside services.
- **Tests.** `tests/*` suites use `@effect/vitest` on `bun test`: every test is `it.effect('...', () => Effect.gen(function* () {...}))` (`it.layer` for shared layers), with `Db` and services provided as layers from `tests/test-kit`. No `async` test bodies, no `runPromise` in tests, no `try`/`catch`; assert failures with `Effect.flip`/`Effect.exit`. Time-dependent tests use `TestClock`.
- **React.** Service-calling state and live database reads live in `@effect/atom-react` atoms (`databaseQueryAtom` for reads).
- **Logging.** The `makeLoggerLayer` layer from `@budgie/contracts` is the only sink. `EXPO_PUBLIC_LOGGING_DISABLE=true` suppresses release-bundle output; Metro dev bundles still log through `__DEV__`. App-specific Metro commands and bundle-id traps live in `packages/app/AGENTS.md`.

## Tech Stack

| Package       | Stack                                                                                                                                                                                                                                                                                                                                                                          |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **app**       | Expo 58, React 19 + Compiler, Expo Router 58, Drizzle ORM, Uniwind 1.12, Lingui 6.13                                                                                                                                                                                                                                                                                           |
| **ai**        | Pure TypeScript, Effect                                                                                                                                                                                                                                                                                                                                                        |
| **contracts** | Drizzle ORM, Effect, `makeLoggerLayer`                                                                                                                                                                                                                                                                                                                                         |
| **landing**   | Next.js 16, React 19, Tailwind CSS 4, Lingui 6.13                                                                                                                                                                                                                                                                                                                              |
| **sync**      | Effect (`effect/http`, Schema), date-fns                                                                                                                                                                                                                                                                                                                                       |
| **Build**     | Bun 1.5.0 (install, scripts, tests, format, type check, lint), Node >= 22.22.2 (Expo, Metro, Next), TurboRepo 2.11.17, tsrs from `@effect/tsgo` 0.79 (`effect-tsgo tsrs`) + TypeScript 6 API, `bun lint` + local `lint-rules/` JS plugin (no ESLint, no Oxlint); `effect-tsgo tsrs` reports the Effect rules |

## Workflow

1. **Fresh clone:** `bun install`
2. **After contracts changes:** `bun run build --filter=@budgie/contracts` if Metro or `db:generate` needs the new output; the root `ts` and `test` build it themselves
3. **Before commit:** Husky runs `bun run ts`, then lint-staged applies Oxlint, Oxfmt, and package sorting before commitlint validates the message
4. **Before the push:** Run `bun run format && bun run ts && bun run lint` and the tests you added or changed once, on the final version. CI runs `deadcode`, `cpd`, the builds and every whole suite, so don't run those locally first. Run one only to reproduce a CI failure, or for what CI doesn't cover.
5. **Commit after every accepted change.** During interactive/live-tweak sessions, each user-approved fix or feature increment gets its own focused conventional commit immediately (validated via ts + lint first) — do not batch unrelated accepted changes into one commit or leave approved work uncommitted.
6. **Do not commit new Markdown notes from agent work unless explicitly requested.** If a local instruction, scratch note, report, or generated Markdown file is needed only for the working session, keep it untracked and add the local pattern to `.gitignore` instead of committing it.

## Simulator Dev Testing

### Every simulator runs slim (canonical rule)

Every iOS simulator this repo touches — local Mac, remote Mac fleet, or CI — runs slim, in the order **boot → slim → install → drive**. The rule, the reasoning, and the `profiles/ci.json` profile are owned by mobile-ci: [docs/self-hosted-runners.md#every-simulator-runs-slim](https://github.com/rnw-community/mobile-ci/blob/v6.0.0/docs/self-hosted-runners.md#every-simulator-runs-slim). Budgie commits no profile and no copy of the helper.

How to invoke it here:

- Once per Mac: `brew install mobai-app/tap/simslim`.
- By hand: `xcrun simctl boot <udid>`, then `. tests/app-tests/scripts/mobile-ci-slim-simulator.sh && slim_simulator <udid>`, then install and drive. That shim fetches mobile-ci's shared `scripts/slim-simulator.sh` at `MOBILE_CI_REF` (the single pin, currently v6.0.0 by SHA), caches it, and fails fast when it cannot. Every repo script that boots a simulator sources it.
- In CI nothing is passed: every simulator comes from the simlock farm, whose workers boot them slim before a lease is granted.

### serve-sim

1. For dev-client feature checks and debugging, use the local `serve-sim` skill and the Codex in-app browser.
2. Read `.agents/skills/serve-sim/SKILL.md` before using serve-sim. Follow its referenced workflow files when interacting with the simulator.
3. Always check existing serve-sim state first: `npx --yes serve-sim --list -q`. Reuse a matching running device when it exists.
4. Understand the two layers: `npx --yes serve-sim <device>` starts a browser preview UI; `npx --yes serve-sim --detach -q <device>` may start only the per-device stream helper. If `http://localhost:<port>/` returns 404, that URL is a raw helper, not the preview UI.
5. For manual testing in the in-app browser, start or keep one foreground preview server: `npx --yes serve-sim -p <free-preview-port> <udid-or-name>`. The preview URL is the browser URL to open.
6. One preview server can manage multiple simulators if several device UDIDs/names are passed. Each simulator still has its own helper and raw stream; discover those with `--list -q`.
7. For separate manual sessions, use separate preview ports, for example `-p 3200` and `-p 3210`.
8. Do not hardcode serve-sim ports. Use the returned `url`, `streamUrl`, and `wsUrl`; ports differ when multiple simulators or sessions are running.
9. When several simulators are booted, target the requested device with `-d <udid|name>` for taps, buttons, rotation, permissions, and other subcommands.
10. Run serve-sim with project Node `>=22`; taps can fail on older shell Node versions.
11. Use `serve-sim tap` for taps. Use normalized coordinates only.
12. Dev-client checks are not acceptance evidence. Only the e2e suite (`e2e/`) run against a clean E2E build counts.

## Remote Mac Fleet

The dev box is Linux and cannot boot iOS simulators. It reaches two Macs over SSH for simulator work, and the Mac Studio's simlock farm (`http://10.10.1.28:4700` on the LAN) for e2e runs and media capture:

- `macstudio` (`ssh macstudio`) — the capture machine: macOS + Xcode, reached through the Cloudflare tunnel `macstudio.vitaliiyehorov.dev` (`ProxyCommand cloudflared access ssh`). Homebrew tools (`magick`, `ffmpeg`) are not on a non-interactive SSH `PATH`; export `PATH="/opt/homebrew/bin:$PATH"` first. Treat it as off-limits while it is overloaded.
- `macmini` (`ssh macmini`, `192.168.1.35`) — LAN machine, now on Xcode 26.6 + iOS 26.5 runtime with iPhone 17 simulators, so it is the preferred host for interactive simulator runs. Homebrew Node is present; install Bun with `curl -fsSL https://bun.com/install | bash -s bun-v1.5.0`. `sudo` requires a password.

Rules:

1. Use the repo's own pipeline, not hand-driven sims, to produce committed assets: `capture-store-screenshots.sh --app <Base.app>` with `--config .github/landing-media.config.json` (the default config is the store one — always pass it), from this Linux box with `SIMLOCK_URL`/`SIMLOCK_TOKEN` set and `npm ci && npm run simlock:install` done in `e2e/`, then compose and manifest. It captures through the e2e project's media capture (`e2e/media.config.ts`; scenes in `e2e/support/media/scenes.ts`) on leased simulators. `serve-sim` (`.agents/skills/serve-sim/SKILL.md`) is for interactive tapping/preview, not for capture.
2. `compose-web-media.sh` runs on this Linux box (the Mac's `/bin/bash` 3.2 has no `mapfile`): from the raw tree (`landing-raw/raw/ios/<device-slug>/<locale>/<appearance>/`), `bash packages/app/fastlane/screenshots/design/compose-web-media.sh --raw-dir <raw> --output packages/landing/public/media --scenes <a,b>` and `bun run --filter @budgie-at/landing media:manifest`.
    The canonical copies of `frame-device.sh`, `compose-web-media.sh` and `compose-web-clips.sh` now live in rnw-community/mobile-ci `scripts/media/` (lifted from these, pixel-parity tested against them), wrapped by the `rnw-community/mobile-ci/actions/compose-media@v6.0.0` action. No CI job composes media today, so the local scripts stay (`compose-screenshots.sh` sources `frame-device.sh`, and `test-compose-web-*.sh` cover them); a CI media job must use the action, not these scripts. To run the pinned upstream version locally (its flags differ: `--input-dir <raw>/ios/iphone-17-pro-max --output-dir <out> --output-template '{slug}/{dir}/{name}@2x'`): `for f in media-common.sh frame-device.sh compose-web-media.sh compose-web-clips.sh; do curl -fsSL "https://raw.githubusercontent.com/rnw-community/mobile-ci/v6.0.0/scripts/media/$f" -o "/tmp/mobile-ci-media/$f"; done` (after `mkdir -p /tmp/mobile-ci-media`).
3. Pass the packaged `Base.app` of the current branch with `--app` (a CI `ios-e2e-app-e2e` artifact, or the AI build's `ios-e2e-app-e2e-ai` for the AI scenes). Rebuild when app UI changed.
4. A single-scene run replaces the whole device raw directory, so pass every scene you need to one invocation.
5. **Interactive simulator runs (dev checks)** — use `serve-sim` (Evan Bacon): `npx --yes serve-sim`. Both Macs need `simslim` on `PATH` (`brew install mobai-app/tap/simslim`) because every simulator runs slim — see [Simulator Dev Testing](#every-simulator-runs-slim-canonical-rule). Verified path on macmini (Xcode 26.6 + iOS 26.5 runtime):
    1. Sync the worktree with a tar pipe — macmini's `rsync` is `openrsync` and rejects GNU flags: `tar czf - --exclude=.git --exclude=node_modules --exclude=dist … . | ssh macmini 'tar xzf - -C ~/budgie-runway'`.
    2. `bun install && bun run build` with `LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8` (install Bun first: `curl -fsSL https://bun.com/install | bash -s bun-v1.5.0`).
    3. `cd packages/app && APP_VARIANT=e2e npx expo prebuild -p ios --clean`.
    4. `xcodebuild -workspace ios/budgieE2E.xcworkspace -scheme budgieE2E -configuration Release -sdk iphonesimulator -destination 'platform=iOS Simulator,id=<udid>' -derivedDataPath ~/runway-derived CODE_SIGN_IDENTITY=- AD_HOC_CODE_SIGNING_ALLOWED=YES PROVISIONING_PROFILE_SPECIFIER= ONLY_ACTIVE_ARCH=YES ARCHS=arm64 EXCLUDED_ARCHS=x86_64 build`. Never `CODE_SIGNING_ALLOWED=NO`: the unsigned app is killed at launch, skips re-signing stripped embedded frameworks, and omits simulator entitlements (`__TEXT,__entitlements`, breaking Keychain / `SecureStore` at boot with `-34018` and app-group entitlements; see `tests/app-tests/E2E-RUNBOOK.md`). Do not use `expo run:ios` — it mis-detects the simulator UDID as a physical device and demands code signing.
    5. `xcrun simctl boot <udid>`, then `. tests/app-tests/scripts/mobile-ci-slim-simulator.sh && slim_simulator <udid>`, then `xcrun simctl install <udid> …/budgieE2E.app`; inject a DB at `<app-container>/Documents/SQLite/budgie.db`; `xcrun simctl launch <udid> com.vitalyiegorov.budgie.e2e`; deep-link `budgie://<route>` and tap the system "Open?" prompt via serve-sim.
    6. Stream on the Mac (`npx --yes serve-sim -p <port> <udid>`), expose with `cloudflared tunnel --url http://127.0.0.1:<port>`, and open the `*.trycloudflare.com` URL in the T3 preview. Drive with `serve-sim tap -d <udid> <x> <y>` and `serve-sim gesture -d <udid> '{"type":"begin","x":..,"y":..}'`.

Never print `~/.cloudflared` secrets or tunnel tokens; kill Metro/serve-sim/cloudflared when done; restore any shared Mac checkout you touched (`git checkout -f <branch> && git clean -fd`).

## E2E Testing

1. Prefer black-box E2E flows over app-owned test hooks.
2. Use real user-visible import paths for database backups and bank PDFs.
3. A deep link is acceptable only for navigation shortcuts, for example opening Settings at a specific anchor.
4. Seed fixtures through simulator or emulator setup scripts, not through hidden app services.
5. Run e2e verification only against a clean E2E build from the current branch. Dev-client or Metro runs are useful for debugging, but they are not acceptance evidence and must not be reported as passing E2E.
6. A passed iOS E2E job in CI on the current head is the verification; a skipped one proves nothing. To reproduce a failure, or for what that job skips or doesn't cover, build the E2E app with `APP_VARIANT=e2e` (or take the branch's `ios-e2e-app-e2e` CI artifact), then run the specs concerned against it on the simlock farm (`npx e2e run --target ios` in `e2e/`, with `E2E_APP_PATH`, `SIMLOCK_URL` and `SIMLOCK_TOKEN` set). Local build/run procedure and cache/stale-binary traps: `tests/app-tests/E2E-RUNBOOK.md`.
7. If an e2e test needs a stable selector for an existing control, add a `testID` to that control instead of using fragile coordinates where possible.
8. Any new `testID` or other app-code change used by E2E requires rebuilding and reinstalling the E2E app before rerunning the test.
9. When an app component derives a child or state-specific `testID` from a base id, use `testID` from `packages/app/src/@generic/utils/test-id.util.ts` and spread it in JSX, for example `<Text {...testID(parentTestID, 'Label')} />`. If the component already has a `testID` prop in scope, alias the import as `testIDProps`. Do not hand-build strings like `` `${testID}.Label` `` inside components. Selector factory files that intentionally create canonical ids are excluded.
10. Do not add app relaunches or restarts (`app.restart()`, `app.open()` mid-test) to e2e tests without explicit user approval for that exact case.

### E2E Robustness

1. Wait for the destination identity once, not container plus child plus redundant assert.
2. After `scrollUntilVisible` on a tappable card inside a scroll view, let the list settle before tapping.
3. Do not wrap ordinary taps in retry loops. If a tap is flaky, fix the state before the tap.
4. Use retries only for real native edge cases like submit/relaunch, not as a generic band-aid.
5. Keep flows state-driven: positive target checks beat blind waits and negative assertions.
6. Date-sensitive fixtures must be refreshed before the suite so test time and app time stay aligned.
7. Shared subflows must stay minimal and deterministic. Do not add recovery branches, retries, relaunches, or alternative navigation paths without explicit user approval.
8. If a stable deeplink already exists for setup or navigation, prefer it over replaying UI navigation in a test.
9. If a flow appears fundamentally broken, stop and ask the user before adding test-side workaround logic.
10. System or simulator prompts outside the app, such as Apple account verification sheets, are environment noise and must not be treated as app or test regressions.
11. Settings flows must verify the user-visible outcome after a toggle, not only the switch interaction itself.
12. When a correct selector matches the right element but the native control only responds to a specific hit target inside that element, tap the locator with `{ position }` at a relative point inside its bounds. Prefer this over absolute screen coordinates.

## PR Review

- **Simplify after the PR opens, until nothing vital remains** - Once a PR is open, the authoring agent reviews its own full diff against this prompt: "Ensure to remove all overengineering, reduce complexity, ensure SOTA solution with minimal code possible following all repo standards". Apply every vital improvement it finds, re-run the validation gates, push, and review again. Repeat until a round finds no vital improvement left, then note the rounds and their outcomes in a PR comment. Never merge before the last round comes back clean on the current head.
- **Read and analyze every bot comment** - Never skip or silently dismiss review comments from bots (CodeRabbit, Copilot, Vercel Agent, Claude, or any other). Fetch all of them, including inline comments (`gh api repos/<owner>/<repo>/pulls/<n>/comments`) and nitpicks collapsed inside `<details>` blocks, which `gh pr view` truncates. "Only address human feedback" governs what you **change**, not what you **read**.
- **Validate each bot finding against the codebase before judging it** - Verify the claim by reading the cited code, tracing the actual behavior, and checking the convention the bot invokes against what the repo really does. Bots routinely generalize a rule from one package to another that uses a different convention, cite a guideline that has a documented exception, or flag duplication the repo's own `bun run cpd` gate already passes. State a verdict per finding — valid / partially valid / invalid — with the concrete evidence that settles it.
- **Act on the verdicts: fix valid findings, refute invalid ones — always on the PR thread** - Valid or partially valid → apply the minimal correct fix (address the root cause, not necessarily the bot's literal diff) and reply on the comment thread describing what was fixed. Invalid → reply with the line-level evidence refuting it and resolve the thread. Never apply a bot's suggested diff blindly just because it is offered as a "quick win", and never merge with an unanswered bot thread. When a valid finding would expand the PR's scope, file a follow-up issue instead and say so on the thread.
- **Never lower a timeout, weaken an assertion, or relax a test on a bot's say-so when the test has not been run** - Guessing toward flakiness is worse than an over-generous wait.
- **Note when a bot review is incomplete** - Rate limits, partial runs, and reviews that predate the latest commits produce misleadingly short findings lists. Say so rather than implying the PR came back clean.
- **Review all changes before finishing** - Check for unused imports and unnecessary code
- **Fix review feedback without utility sprawl** - Do not resolve review findings by creating single-consumer utility files. Inline service-specific logic as private methods, keep tracing on `Effect.fn`, and keep only genuinely shared helpers in `/utils`.

## Important Notes

- Always use `bun` (never npm, pnpm or yarn). `e2e/` is the one npm project: mobile-ci installs it with `npm ci`
- After table changes in contracts: `cd packages/app && bun run db:generate`
- Never modify `.jscpd.json` - fix duplication in source code
- Each package has its own CLAUDE.md with package-specific rules

## Token Usage Efficiency

**CRITICAL: Minimize token usage. Avoid looping on lint fixes.**

- If a lint rule (like `max-lines-per-function`) requires multiple refactoring attempts, add `eslint-disable` comment instead
- Ask for confirmation before attempting complex refactors - do not go back and forth
- Layout files (`_layout.tsx`) inherently need many lines - disable `max-lines-per-function` there
- **NEVER use `jscpd:ignore-start/end` in code files** - only allowed in JSX route files (e.g., `expense.tsx`, `income.tsx`, `transfer.tsx`). Fix duplication in source code by extracting shared logic instead

## Acceptable ESLint Disable Comments

Add `eslint-disable-next-line` with justification for these specific cases:

| Rule                            | When to Disable                                                                                                                                           | Justification Pattern                                                        |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `max-statements`                | Form orchestration components with multiple hooks/handlers                                                                                                | `-- Form orchestration component with multiple hooks and handlers`           |
| `max-lines-per-function`        | Layout files, complex form components                                                                                                                     | `-- Layout/form component requires many lines`                               |
| `max-lines`                     | Files that own a single multi-stage SQL pipeline or a large generated enum (e.g. `UserIconNameEnum`) where splitting would fragment a single logical unit | `-- File owns a single multi-stage SQL/CTE pipeline that must stay together` |
| `@typescript-eslint/max-params` | Existing public APIs must preserve positional argument shape.                                                                                             | `-- Existing public API intentionally keeps positional arguments`            |
| `func-style`                    | Next.js `generateMetadata` requires `export async function`, not `const`                                                                                  | `-- Next.js generateMetadata must be a function declaration`                 |

Example:

```typescript
// eslint-disable-next-line max-statements -- Form orchestration component with multiple hooks and handlers
export const MyFormComponent = (props: Props) => { ... };
```

## Issue Tracking

Work is tracked as GitHub issues linked as **native sub-issues** of the relevant epic — never as task-list checkboxes; checkboxes in an epic body are a reading aid, not the source of truth. GitHub caps sub-issues at 100 per epic, so a program that outgrows that splits into milestone/phase epics rather than flattening into one.

Every issue states acceptance criteria, including the validation commands required to close it.

Label taxonomy (one line per prefix — see label descriptions in the repo for exact wording):

- `status:*` — `ready` | `in-progress` | `blocked` | `review`
- `kind:*` — `bug` | `feat` | `test` | `docs` | `perf` | `regression`
- `priority:*` — `P0` blocker | `P1` schedule now | `P2` do when the area is open | `P3` nice to have
- `needs:*` — `decision` | `repro` | `triage`
- `agent:*` — which agent/model claimed the issue (e.g. `agent:claude`)
- `area:*` — one per package plus cross-cutting areas (`e2e`, `ci`, `media`)

Claiming an issue: post a comment in this exact format, then set `status:in-progress` and `agent:<model>`.

```text
CLAIM <UTC timestamp> — model: <model> — session: <session id>
Scope: <what you will and will not do>
Files: <files you expect to touch>
Expires: <timestamp ~4h out>
```

An expired claim is void — anyone may reclaim the issue. When a PR opens against the issue, set `status:review` and comment with the PR reference. One PR per issue. Branch names mirror the commit type: `type/kebab-slug`. PR titles follow the same `type(scope): description` convention as commits. Close the issue with evidence: the merged PR plus the validation output that proves the acceptance criteria pass.

The coordinator (main/orchestrating agent) runs builds, gates, and git operations; subagents keep their edits scoped to the files listed in their claim.

`CLAUDE.md` is a symlink to this file — no separate copy to keep in sync (`readlink CLAUDE.md` to confirm before assuming otherwise).

## Local Documentation

The `docs/plans/` and `docs/superpowers/` folders contain design documents, specs, and implementation plans (including those produced by the superpowers brainstorming and writing-plans skills). These folders are gitignored for local-only usage — plans and specs are working documents that don't need version control.

Agents must not create or commit plans or design docs unless explicitly requested by a human.
