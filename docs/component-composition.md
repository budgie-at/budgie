# Component Composition Guide

Rules for building React components that stay small, declarative, and composable. Written after the transaction context-menu refactor, where a 270-line component with an 11-prop child bag, 4 free functions above the component, and a 4-level delegate-hook chain had to be decomposed. This guide exists so that shape never appears again.

Enforced automatically where possible: Oxlint loads the `budgie/max-component-props` rule through its JavaScript-plugin bridge (see `lint-rules/rules/max-component-props.mjs`) and errors on any `Props` / `*PropsInterface` with more than 8 own members. There is no allow list; refactor instead.

## 1. Prop budget: more than 8 props is a design failure

A component approaching the limit is almost always one of these, each with a known fix:

| Smell | Fix |
| --- | --- |
| Prop relay — parent computes N values, child just lays them out | Delete the relay component; render the leaf components directly in the parent (children composition) |
| Prop bag of `canX` booleans + `onX` handlers per menu/list item | Compound components reading shared context (see §2) |
| Boolean mode props (`isRefund`, `isCompact`) that switch icon/label/testID triples | Explicit variant components (see §3) |
| Config-object-as-props (10 display options) | Split the component, or accept `children` for the variable region |

Reaching for an allow list, an `eslint-disable`, or an `extends` chain to dodge the member count is prohibited. The rule counts own members only — inheriting 8 members via `extends Pick<...>` to hide them is the same failure wearing a coat.

## 2. Compound components over prop bags

When a parent renders a set of items that all need the same ambient behaviour (a close function, a form), do not thread it through props item-by-item and do not build an `Items` middleman component. Provide a small context whose default is a real empty value and make each item self-contained.

Reference implementation: `packages/app/src/transaction/components/transaction-list-context-menu/` with `@generic/context/actions-menu.context.ts`. The parent is a thin shell:

```tsx
<PopoverMenu isOpen={isOpen} onClose={closeMenu} onCloseComplete={handleCloseComplete} anchor={anchor}>
    <ActionsMenuContext value={closeMenu}>
        <View className="py-sm">
            <TransactionListEditMenuItem transaction={transaction} />
            <TransactionListConvertToRefundMenuItem transaction={transaction} />
            <TransactionListConvertToTransferMenuItem transaction={transaction} />
            <TransactionListStartDepositMenuItem transaction={transaction} />
            <TransactionListConvertToInstallmentMenuItem transaction={transaction} />
            <TransactionListAttachDebtMenuItem transaction={transaction} />
            <TransactionListDeleteMenuItem transaction={transaction} />
            <TransactionListRevertMenuItem transaction={transaction} />
        </View>
    </ActionsMenuContext>
</PopoverMenu>
```

Each item component:

- takes the entity as its only prop and renders `ActionsMenuItem`, which reads `closeMenu` from the context (`use()` accessor, default `emptyFn`),
- computes its own visibility from the entity and returns `null` when hidden,
- owns its own action logic, hooks, and i18n strings,
- carries its own `testID` from the selector file.

The parent never knows which items are visible or what they do. Adding a menu action is adding one file plus one JSX line — no new props anywhere.

## 3. Explicit variants over boolean modes

A boolean prop that flips icon + label + testID together is two components wearing one name. Split them:

```tsx
// Bad — one component, boolean mode
<TransactionListConvertMenuItem isRefund onConvert={...} />
<TransactionListConvertMenuItem onConvert={...} />

// Good — two explicit components
<TransactionListConvertToRefundMenuItem />
<TransactionListConvertToTransferMenuItem />
```

Same for state-parametrized triples (`actionIcon`/`actionLabel`/`actionTestID` chosen by `isConsolidated`): render `<DeleteMenuItem />` or `<RevertMenuItem />` explicitly instead of parametrizing one item.

Visibility booleans follow the same logic: `isVisible` props are prohibited. Either the caller conditionally renders (`{canConvert ? <Item /> : null}`) or, in compound components, the item decides for itself from context.

## 4. Nothing above the component

A component file contains imports, the inline `Props` interface, and the component. That is the whole file.

- Multi-step pure derivations → private helpers are acceptable only while they are trivial one-liners; anything with branching belongs in a named function file per existing rules, or inside the dedicated child component that consumes it.
- A hook defined above a component → move it to the module's `hook/` folder. A hook earns its own file only if it encapsulates real state/refs/effects (rule 48); otherwise inline its body.
- An inline anonymous object type in a function signature → rule 19 violation; derive from existing interfaces (`Pick<...>`) or add a proper `/interface` file.
- Passing `t`, `formatDigits`, or other hook results as function parameters into module-level free functions is the tell that the function wants to be a component or a hook. Make it one.

## 5. Hooks must earn their existence

A hook whose body is one call to another hook plus constants (strings, an enum literal, a settings key) is ceremony — inline it into its consumers and delete it. Verified sweep (2026-07): the only legitimate shapes found app-wide are:

- `useSyncExternalStore` bridges to service singletons (canonical service→React boundary),
- hooks composing 2+ sources with real derived/branching logic,
- hooks holding state/refs/effects,
- shared shapes with high fan-out (e.g. `useDisplayFormatDigits`, 8 consumers).

Before creating a `useXxxActions`-style wrapper chain, count: every layer must add real composition (a modal + handler + navigation is the minimum bar), and single-consumer layers get inlined into the consumer component if that does not force a new lint disable. The update-transaction chain is the reference: it was 4 levels / 5 params interfaces and is now 2 levels / 2 interfaces with identical behavior.

## 6. Deferred-close menus (RN Modal safety)

Menu items whose action opens another modal/sheet must defer the action until the popover close completes: `closeMenu(afterClose)` stores the action, `onCloseComplete` runs it (`@generic/hook/use-deferred-menu-close.hook.ts`). Running such actions synchronously before close completion recreates a Modal unmount/remount race that froze the UI (fixed 2026-07). Never "simplify" the pending-action ref away.

## 7. Shared chart modes

`CurrencyMarketChart` draws every interactive line chart. `valueKind` selects what the values mean, so a new meaning is a mode of this chart, never a second chart component.

| Mode | Used by | Tone | Labels |
| --- | --- | --- | --- |
| `PRICE` | currency, security and fund prices | gain or loss | date chip, formatted from the live settings |
| `NET_WORTH` | Wealth overview | gain or loss, neutral while amounts are hidden | hero above the chart |
| `SAVINGS` | monthly income minus expenses in Ask Budgie | always neutral | `readout` on each point |

The owner approved the `SAVINGS` mode on 2 January 2027 ("Yes, add the interactive savings mode"). Its rules:

- Each point carries a `readout` with the month and the amount that the answer text shows. The chip prints it unchanged, so a later currency, cents or language setting cannot change an old answer. The screen reader says a deficit in words (“minus €50.00”), because a leading hyphen can go unspoken.
- The label of an unfinished month says so, and it is the end label at rest. Its line stays solid, because the month to date is an actual amount and not an estimate.
- The cursor, the date and amount, and the dimmed part of the line are all drawn from the committed `selectedIndex`, so one frame never mixes two months. The other modes keep the cursor on the UI thread, because they have far more points.
- The answer text above the chart already starts with “Actual savings”, so the chart adds no caption. Its screen reader label still names it.
- The plot spans at least one typical month of savings, so small differences stay small. The zero line appears when the series crosses zero.
- The caller unmounts the chart while amounts are hidden, and shows text alone when a month is missing.

```tsx
<CurrencyMarketChart
    prices={[
        { price: 145.02, priceDate: '2026-05-01', readout: { label: 'May 2026', value: '€145.02' } },
        {
            price: -50,
            priceDate: '2026-06-01',
            readout: { label: 'June 2026 (month to date)', value: '-€50.00' }
        }
    ]}
    selectedIndex={selectedIndex}
    rangeLabel="May 2026 – June 2026 (month to date)"
    startLabel="May 2026"
    endLabel="June 2026 (month to date)"
    testID={FinanceChatSelector.Savings}
    valueKind={MarketChartValueKindEnum.SAVINGS}
    onScrub={setSelectedIndex}
/>
```

## 8. Tables in Ask Budgie

The owner asked for tables on 2 January 2027 ("teach it to render tables"). `FinanceChatTable` (`packages/app/src/finance-chat/component/finance-chat-table`) belongs to Ask Budgie only and is not a shared table component.

- It replaces the chart or the amount rows only when the source has `table: true`, which the engine sets for an explicit table request. Every other answer keeps its usual visual.
- `buildFinanceChatTable` turns each visual into headers and rows:

| Visual | Columns |
| --- | --- |
| `SAVINGS` | Month, Savings |
| `MONTHS` | Month, Expenses, and Income when `showIncome` is set |
| `AMOUNTS` with a `tableSummary` | Details, Amount |
| `AMOUNTS`, budget | Category, or Budget when a whole budget stands alone; then Spent, Limit |
| `AMOUNTS`, recurring charges | Name, Date, Amount |
| `AMOUNTS`, spending summary | Category, Merchant, Account or Tag when the source has a spending scope, otherwise Name; then Amount |

- A full budget starts with “Overall budget”, set apart from its categories by a hairline, and ends with the engine's `other` row, which makes the spent amounts add up. The engine leaves `other` out where the budget details hide it, such as an event budget without an Other limit. Limits add up only when the whole budget is assigned. A budget or category that stands alone keeps its own name.
- Every budget row over its limit says by how much (“€10.00 over limit”) in the existing destructive budget colour. It sits directly under its row, closer than the next row. Screen readers hear it too.
- A spending summary or a list of upcoming bills with several rows ends with the engine's verified `total` below a hairline, after “Show more”. While rows are hidden, its label says how many it covers (“Total for all 15”). The total due leaves its date blank. The app never adds up rows itself.
- A verified comparison or hypothetical cut carries a `tableSummary`. Its rows print the engine's `formatted` amount unchanged and get no total.
- Budget limits and due dates are muted, like in the ordinary answer.
- `hasFinanceChatVisual` picks the source to show. A spending summary with one row is shown only as a requested table, so it never hides another chart in the same answer. The same goes for a visual with a `tableSummary`, because the ordinary answer already states its amounts.
- Savings rows print the stored `label` and `formatted` unchanged. Other amounts show at least two decimals, even when the decimals setting hides them, so a table never rounds away a difference.
- Only the stored savings label says “(month to date)”. `MONTHS` rows show the plain month, because the visual does not say where its last month ends. The answer heading states the period.
- The source line below a table leaves out the dates and any name that the heading already states. It keeps the source and every other filter.
- Names wrap and are never cut, and get two thirds of the width in two-column tables. Amounts are right-aligned with tabular digits and shrink before they would wrap.
- At large text sizes each row stacks: the name first, then one line per column with its header, with a hairline between rows. The header row is hidden. A row with a single value does not repeat its header on screen, but screen readers still hear it. Its name and value share a line, where a long name wraps beside the value. The value moves to its own line only when it needs more than half the width.
- A screen reader reads one row at a time with its column names, and says a negative amount in words.
- Tables longer than 12 rows, not counting the overall budget and the total, start with 12 and “Show more”. The answer opens at its first line.
- The answer text must not repeat the rows, because it is also the screen reader announcement.

```tsx
<FinanceChatTable source={source} visual={visual} />
```
