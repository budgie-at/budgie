# Rejected lint rules

Rules that are off, or exempted for a path, and why. Recheck after every Oxlint or `@effect/tsgo` upgrade: set the rule to `error`, run `pnpm lint`, count.

| Rule | Hits | Date | Reason |
| --- | ---: | --- | --- |
| `typescript/prefer-readonly-parameter-types` | 11594 | 2026-12-22 | Every mutable library type in a signature (drizzle rows, React props). |
| `unicorn/no-array-callback-reference` | 1175 | 2026-12-22 | Point-free callbacks are the Effect and data-mapping style here. |
| `import/max-dependencies` | 1044 | 2026-12-22 | Import count is not a design signal with one export per file. |
| `unicorn/consistent-function-scoping` | 531 | 2026-12-22 | Local closures are intentional; hoisting them is a mass rewrite. |
| `unicorn/no-array-sort` | 293 | 2026-12-22 | Its fix is `toSorted`, which Hermes does not have (banned above). |
| `effecttsgo/missed-pipeable-opportunity` | 157 | 2026-12-22 | `@effect/tsgo` 0.79 flags the data-first `Effect.flatMap(Service, ...)` form used across the app. `--fix` does not apply it. |
| `typescript/strict-boolean-expressions` | 132 | 2026-12-22 | `effecttsgo/strict-boolean-expressions` stays on for domain packages. |
| `oxc/no-map-spread` | 87 | 2026-12-22 | Mapping rows to new objects is deliberate; the alternative mutates. |
| `typescript/strict-void-return` | 87 | 2026-12-22 | Callback props that return ignored values. |
| `unicorn/no-useless-undefined` | 86 | 2026-12-22 | Conflicts with explicit `undefined` arguments in tests. |
| `effecttsgo/prefer-effect-array` | 6024 | 2026-12-22 | Effect migration preference, not a defect. |
| `effecttsgo/prefer-effect-string` | 1294 | 2026-12-22 | Effect migration preference, not a defect. |
| `effecttsgo/global-date` | 1030 | 2026-12-22 | `Date` is the domain and storage type. |
| `effecttsgo/api-stability-leak` | 964 | 2026-12-22 | Packages are private; no published API to keep stable. |
| `effecttsgo/missing-pipeable-signature` | 645 | 2026-12-22 | Private helpers need no dual signature. |
| `effecttsgo/missing-concurrency-option` | 439 | 2026-12-22 | Sequential is the intended default for SQLite work. |
| `effecttsgo/prefer-effect-record` | 302 | 2026-12-22 | Effect migration preference, not a defect. |
| `effecttsgo/deterministic-keys` | 296 | 2026-12-22 | Service ids are already checked by `budgie/effect-service-id`. |
| `effecttsgo/no-static-layer-on-service` | 266 | 2026-12-22 | Services declare their layer as a static by convention. |
| `effecttsgo/prefer-effect-number` | 235 | 2026-12-22 | Effect migration preference, not a defect. |
| `effecttsgo/global-json` | 57 | 2026-12-22 | `effecttsgo/global-json-in-effect` stays on. |
| `effecttsgo/sql-tagged-row-type-to-sql-schema` | 6 | 2026-12-22 | Needs a Schema migration of raw SQL rows. |
| `unicorn/no-useless-switch-case` | 43 | 2026-12-22 | Conflicts with exhaustive switches. |
| `import/first` | 39 | 2026-12-22 | Tests declare mocks before importing the module under test. |
| `unicorn/prefer-at` | 27 | 2026-12-22 | Taste; `.at()` widens the type to include `undefined`. |
| `unicorn/prefer-array-find` | 22 | 2026-12-22 | Taste; hits are in tests. |
| `typescript/parameter-properties` | 18 | 2026-12-22 | Constructor parameter properties are used; no safe autofix. |
| `vitest/no-conditional-in-test` | 16 | 2026-12-22 | Off in tests only. |
| `unicorn/prefer-number-coercion` | 15 | 2026-12-22 | `Number()` parses differently from `parseFloat`/`parseInt`, which would change money parsing. |
| `unicorn/no-array-reverse` | 14 | 2026-12-22 | Its fix is `toReversed`, which Hermes does not have. |
| `react/no-react-children` | 12 | 2026-12-22 | Needs component redesign. |
| `react/no-array-index-key` | 9 | 2026-12-22 | Static lists without stable ids. |
| `unicorn/prefer-code-point` | 7 | 2026-12-22 | Changes behaviour outside the BMP. |
| `unicorn/prefer-dom-node-dataset` | 6 | 2026-12-22 | Taste. |
| `react/no-clone-element` | 5 | 2026-12-22 | Needs component redesign. |
| `react/no-object-type-as-default-prop` | 5 | 2026-12-22 | React Compiler memoizes. |
| `react/no-unstable-nested-components` | 5 | 2026-12-22 | One date picker passing render props to a library. |
| `react/rules-of-hooks (outside `.tsx` and hooks)` | 5 | 2026-12-22 | `Db.use` and test render helpers are not hooks. It stays on for `.tsx` and `.hook.ts`. |
| `react/jsx-no-useless-fragment` | 3 | 2026-12-22 | Fragments normalise `children` to an element. |
| `unicorn/prefer-query-selector` | 2 | 2026-12-22 | Taste. |
| `unicorn/no-object-as-default-parameter` | 2 | 2026-12-22 | Test builders. |
| `oxc/approx-constant` | 2 | 2026-12-22 | Off in tests only: fixture OCR coordinates, not constants. |
| `unicorn/prefer-array-index-of` | 1 | 2026-12-22 | `indexOf` rejects a wider value against a literal tuple. |
| `unicorn/prefer-single-call` | 1 | 2026-12-22 | Taste. |
| `unicorn/no-immediate-mutation` | 1 | 2026-12-22 | Taste. |
| `typescript/no-unsafe-enum-assignment` | 1 | 2026-12-22 | False positive after a schema guard in sync apply. |
| `typescript/no-unsafe-class-instance-assignment` | 1 | 2026-12-22 | Ref merging types in a scroll view. |
| `typescript/prefer-reduce-type-parameter` | 0 | 2026-12-22 | Its autofix turns a `[] as const` initial value into invalid syntax. |
| `unicorn/prefer-blob-reading-methods` | 0 | 2026-12-22 | React Native's `Blob` has no `text()` or `arrayBuffer()`. |
| `unicorn/prefer-event-target` | 0 | 2026-12-22 | React Native has no `EventTarget`. |
| `unicorn/prefer-import-meta-properties` | 0 | 2026-12-22 | Metro bundles the app as scripts, without `import.meta`. |
| `unicorn/prefer-top-level-await` | 0 | 2026-12-22 | Metro bundles the app as scripts, without top-level `await`. |

## Narrowed rules and path exemptions

| Scope | Change | Date | Reason |
| --- | --- | --- | --- |
| `**/*.{js,mjs,cjs}` | type-aware `no-unsafe-*`, `no-confusing-void-expression`, `require-unicode-regexp`, size limits, `no-await-in-loop`, `prefer-import-meta-properties`, `prefer-string-replace-all` off | 2026-12-22 | Untyped build scripts (about 1,200 hits once the `pedantic` category covers them). |
| `transfer-quick-form.tsx` | `react/set-state-in-effect` off | 2026-12-22 | One hit: the effect commits the destination amount when the keypad collapses. |
| `typescript/prefer-nullish-coalescing` | `ignorePrimitives.boolean` | 2026-12-22 | `??` would change the result of `disabled \|\| isLoading`. |
| `import/no-unassigned-import` | allows CSS and `server-only` | 2026-12-22 | Side-effect imports by design. |
| 7 files listed in `.oxlintrc.json` | `no-unused-private-class-members` off | 2026-12-22 | Oxlint 1.98 reports used members (oxc-project/oxc#31538), 55 hits. `noUnusedLocals` covers them. |
| 32 files listed in `.oxlintrc.json` | `max-statements` off | 2026-12-22 | Oxlint 1.98 exempts top-level functions only in single-function files. Remove files from the list, never add. |
