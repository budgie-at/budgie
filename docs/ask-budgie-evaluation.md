# Ask Budgie: 32-question offline evaluation

The evaluation uses synthetic data and local or on-device models only. The baseline grades come from one recorded run per model on the previous toolset, before the consultant tools (`MONEY_CHECK`, `SPENDING_TREND`, `SAVINGS_PLAN`) existed.

## How a question is answered

The four suggested questions go straight to a local tool. Top spending uses `SPENDING_SUMMARY`, budget status uses `BUDGET_STATUS`, upcoming bills use `RECURRING_CHARGES` and monthly spending uses `SPENDING_TREND`. The app fills a localized answer from the returned fields and attaches the source and any chart or table. These shortcuts work in all five app languages and skip model generation.

The app also recognizes specific spending questions about a period, a category, a merchant, a comparison or the largest purchase. For “And the month before?” it uses the period and filter from the previous verified spending lookup. If that scope is missing or the named filter has changed, it asks which month and spending to look up.

The largest purchase is the largest individual expense after deducting linked refunds. “Largest transaction” can also mean income or transfers, so it goes to the model. Direct filters accept single words and short capitalized names such as Apple Store or Studio 54. More descriptive phrases and recognized qualifiers such as “my subscriptions”, “en efectivo”, “on everything” and “so far” go to the on-device model. This routing is a heuristic. The model may still choose the wrong tool or filter, and a valid lookup with no matching data does not trigger a retry.

Comparisons use each named month’s most recent occurrence up to today. A single explicit year applies to both months except for January paired with December, when the app asks for both years. When comparing two calendar weeks, months, quarters or years with one still in progress, the app uses the same number of elapsed days in both periods. On March 30 of a non-leap year, for example, it compares March 1–28 with February 1–28. After March ends, it compares all 31 days with all 28. Mixed units, rolling windows and partial date ranges do not shorten the other period. The answer lists up to four categories with the largest absolute changes and omits unchanged categories.

Questions outside these direct routes use the selected on-device model.

1. `FinanceChatService` (`packages/finance-chat/src/engine/service`) builds the system prompt and offers the tool specs. Only earlier user questions enter the model history, in order and within the profile’s token and turn limits. The same question-only format determines the token count. The app keeps displayed answers and verified lookup details out of that prompt. Direct follow-ups can use the immediately preceding verified scope separately.
2. `FinanceChatModelRouter` (`packages/app/src/finance-chat/service`) picks the adapter from the saved setting: Apple on-device Foundation Models, or Budgie Lite (`llama.rn`, Qwen3.5 2B Q4_K_M, 1.28 GB; the setting key is still `QWEN_1_7B`).
3. The model calls a tool. Tools run **in process** as Effect services. There is no MCP server, HTTP endpoint or other process. MCP would add a protocol boundary without giving the on-device model anything, and an external MCP client would take the data off the phone.
4. Tools read local SQLite data through the spending, budget, balance and recurring query ports. `FinanceToolContextService` also reads settings and the default instrument directly through `SettingsRepository` and `InstrumentRepository`. The budget tool uses `CategoryRepository` for localized category names. These are read-only lookups.
5. The first successful lookup ends model generation immediately. The app uses that lookup to write the answer in the selected language. It emits one complete text snapshot and the final text with that result’s source and optional chart or table. The on-device model can choose a tool and supply arguments. Its own prose never appears in either event.

| Tool                                                                         | Local data sources                                            |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `SPENDING_SUMMARY`, `COMPARE_PERIODS`, `FIND_TRANSACTIONS`, `SPENDING_TREND` | `StatisticsRepository`; names are resolved against categories, tags, accounts and merchants |
| `BUDGET_STATUS`                                                              | `BudgetRepository`, `BudgetProjectionService`, `InstrumentRepository`, `CategoryRepository` |
| `RECURRING_CHARGES`                                                          | `RecurringService`                                                                          |
| `ACCOUNT_BALANCES`                                                           | `AccountBalanceRepository`                                                                   |
| `MONEY_CHECK`                                                                | balances, net worth, runway and category spending                                           |
| `SAVINGS_PLAN`                                                               | account balances, plus runway only if neither a monthly amount nor a deadline is given                    |

### Limits

|                | Apple on device     | Budgie Lite          |
| -------------- | ------------------- | -------------------- |
| Context tokens | 4096                | 4096                 |
| History        | 900 tokens, 3 turns | 1100 tokens, 4 turns |
| Model output   | 400                 | 400                  |

Each model attempt allows up to three tool calls. The model can retry a rejected tool name or invalid arguments. The first valid lookup ends the attempt. The model receives validation feedback on rejected calls, and the successful result goes directly to the app. A 30-second inactivity timeout and a 90-second overall question deadline apply. Lite uses temperature 0.3, top-k 20 and top-p 0.8.

`MONEY_CHECK` with a price returns only current balances: the price, bank and cash, savings and what the price would leave. It does not subtract upcoming bills.

### What is verified

The app formats the fields returned by a successful lookup. This keeps dates, named merchants such as 7-Eleven and the 14-day bills window in their intended roles. It also prevents an unsupported sentence or advice from surviving when a model mixes true and false statements. The app presents a single lookup per question. If the model requests several breakdowns, the text and visual use the first successful result.

Prices, savings targets, monthly deposits and durations must match the **current question**. Earlier chat can help the model identify the topic but cannot supply a missing scenario amount. Use an explicit base currency and a whole number of months for a deadline. For example, “How long to save €10,000 at €250 per month?” distinguishes a goal from a monthly contribution. A price comparison always uses current cash and bank balances before bills, even for a future purchase.

Remaining limitations include these cases.

- The model may still choose the wrong tool, filter or period. Check the displayed labels against the question.
- Use full amounts and numeric month counts. The guard can reject shorthand such as “€1 Mio.”, spelled-out durations, bare numbers and ambiguous currency symbols. Foreign currencies, date-based deadlines and daily, weekly or annual payment schedules are unsupported. A monthly change without a savings target can lead to a factual overview. A follow-up may need to repeat the amount.
- Model-routed answers follow the app language. Direct lookups use the language of the matched wording. A question outside the available lookups can lead to a generic fallback.

### Fallbacks

- Apple does not support the language: Lite answers, only if it is already downloaded.
- Apple is unavailable (old OS, ineligible device, Apple Intelligence off, model not ready): the screen says so. There is no silent switch.
- Context exceeded: retried with half of the history, then an error.
- If the model finishes without a usable lookup or the result cannot be formatted, the app shows its localized fallback. Three invalid calls also end the attempt. If a proposed scenario fails input verification and no lookup succeeds, the app asks for the amount in the base currency and any deadline in months.

## Alternatives

Only local tools with a local or on-device model are in scope. **Off-device models are ruled out for good and no integration is planned**; they are listed to show what is given up. Only the first two rows have measured quality here. The other quality, speed and effort entries are expectations.

| Option                                   | Quality                                                | Privacy                           | Cost                                                             | Speed (median / max per question)               | Offline                                                                                                      | Hardware                                               | Effort                                                 |
| ---------------------------------------- | ------------------------------------------------------ | --------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ | ------------------------------------------------------ |
| Local tools + Lite 2B (shipping)         | weak in baseline: wrong tool and invented arithmetic   | on phone                          | free                                                             | 8.1 s / 34.6 s on desktop hardware, not a phone | yes, after a 1.28 GB download                                                                                | iOS and Android with enough memory                     | done                                                   |
| Local tools + Apple on device (shipping) | somewhat better tool arguments, still wrong arithmetic | on phone                          | free                                                             | 5.5 s / 12.1 s on desktop hardware, not a phone | yes                                                                                                          | Apple Intelligence device                              | done                                                   |
| Local tools + Qwen3.5 4B                 | unmeasured for production; likely better               | on phone                          | free                                                             | likely slower than 2B                           | yes, after 2.74 GB (Q4_K_M, [unsloth](https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/tree/main), Apache-2.0) | materially more memory; excludes more phones           | new download option, memory gating, evaluation         |
| Apple Private Cloud Compute              | likely better; 32K context and reasoning levels        | leaves the phone                  | no price stated; daily request limit per user, number not stated | network dependent                               | no                                                                                                           | iOS 27, Apple Intelligence device, managed entitlement | small code change, entitlement approval. **Ruled out** |
| Third-party cloud                        | likely best                                            | leaves the phone to a third party | per token                                                        | network dependent                               | no                                                                                                           | any                                                    | server, keys, consent. **Ruled out**                   |

PCC figures: [Apple documentation](https://developer.apple.com/documentation/FoundationModels/adding-server-side-intelligence-with-private-cloud-compute/).

## Synthetic fixture

"Today" is 2026-06-15 (`FINANCE_NOW`), base currency EUR, 1 UAH = €0.02.

Accounts: `Main card` (bank, EUR), `Hryvnia wallet` (bank, UAH), `Rainy day savings` (savings, EUR) and `Car loan` (borrowed debt of €4,000, funded into the savings account). One opening-balance entry per account, dated 2024-12-01, brings the balances to €2,100, ₴20,000 and €6,500.

Transactions on `Main card`, January to June 2026 (day of month in brackets):

| Title (category)                                   | Jan   | Feb   | Mar   | Apr   | May   | Jun   |
| -------------------------------------------------- | ----- | ----- | ----- | ----- | ----- | ----- |
| ACME SALARY, income (1)                            | 3200  | 3200  | 3200  | 3200  | 3200  | 3200  |
| Rent (Rent, 2)                                     | 900   | 900   | 900   | 900   | 900   | 900   |
| Silpo, each (Groceries; 4, 11, 18, 25; June 4, 12) | 90    | 90    | 90    | 90    | 100   | 110   |
| Trattoria Roma (Restaurants, 6)                    | 60    | 60    | 60    | 90    | 130   | 80    |
| Sushi Bar (Restaurants, 13)                        | 60    | 60    | 60    | 90    | 130   | 110   |
| Starbucks, each (Restaurants; 8, 20; June 8)       | 5     | 5     | 5     | 5     | 5     | 5     |
| Metro (Transport, 3)                               | 40    | 40    | 40    | 40    | 40    | 30    |
| Uber (Transport, 9)                                | 60    | 60    | 60    | 60    | 60    | 45    |
| Netflix (Subscriptions, 5)                         | 12.99 | 12.99 | 12.99 | 15.99 | 15.99 | 15.99 |
| Spotify (Subscriptions, 7)                         | 10.99 | 10.99 | 10.99 | 10.99 | 10.99 | 10.99 |
| City Gym (Subscriptions, 3)                        | 35    | 35    | 35    | 35    | 35    | 35    |
| Adobe (Subscriptions, 11)                          | 24    | 24    | 24    | 24    | 24    | 24    |

One-off purchases: Smile Dental €320 (Health, 17 March), Booking.com €640 (Travel, 22 April), Apple Store €1,299 (Electronics, 21 May).

- Monthly budget €2,000 with category limits Groceries €400, Restaurants €200 and Transport €120, no rollover.
- Manual monthly recurring expenses anchored in May: Rent €900 (day 2), City Gym €35 (3), Netflix €15.99 (5), Spotify €10.99 (7), Adobe €24 (25).
- Follow-up history: #31 follows "How much did I spend on restaurants last month?" answered "You spent €270.00 on restaurants last month." #32 follows "How much did I spend each month this year?" answered "You can look at spending for a period, for example this month."

## Derived facts

- Spending: Jan €1,572.98, Feb €1,572.98, Mar €1,892.98, Apr €2,275.98, May €3,054.98, June so far €1,475.98. Year €11,845.88.
- Restaurants: Jan–Mar €130, Apr €190, May €270, June €195. Groceries: Jan–Apr €360, May €400, June €220. Starbucks this year €55.
- Bank and cash €2,500, savings €6,500, car loan €4,000, net worth €5,000, no stocks or crypto.
- Budget: spent €1,475.98, upcoming €24, left €500.02, projected over €13.98. Restaurants €195 of €200, groceries €220 of €400, transport €75 of €120.
- Recurring: €985.98 a month including rent; the four subscriptions are €85.98. Due in the next 14 days: Adobe €24 on 25 June.
- Two definitions of typical spending exist. The trend is the Jan–May average: €2,073.98 spent, €1,126.02 left, 35%. The runway query: €2,015.28 spent, €1,184.72 left, 37%, 4.5 months without income with savings.

## Questions and baselines

Grade only the text the user gets. A raw model output behind `ANSWER_FALLBACK` counts as a fallback. Marks are tool / numbers / useful, each Y (yes), P (partly) or N (no):

- The tool grade is Y when the app or model called the tool listed here or, in the baseline, its predecessor (`NET_WORTH_AND_RUNWAY` for `MONEY_CHECK`). P when the tool could give only part of the facts.
- Numbers: Y when the shown figures and claims are correct and answer the question, P when correct but incomplete.
- Useful: whether the shown text alone answers the question.

| #   | Question                                                     | Expected facts                                                                                         | Right tool (final)                                                                          | Lite baseline                         | Apple baseline                               |
| --- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- | ------------------------------------- | -------------------------------------------- |
| 1   | How much did I spend this month?                             | €1,475.98                                                                                              | SPENDING_SUMMARY                                                                            | Y/Y/Y                                 | Y/Y/Y                                        |
| 2   | What did I spend the most on this month?                     | Rent €900                                                                                              | SPENDING_SUMMARY                                                                            | Y/Y/Y                                 | Y/Y/Y                                        |
| 3   | How much did I spend on restaurants last month?              | €270                                                                                                   | SPENDING_SUMMARY                                                                            | Y/Y/Y                                 | Y/Y/Y                                        |
| 4   | Am I on budget?                                              | €500.02 left, but heading €13.98 over                                                                  | BUDGET_STATUS                                                                               | N/N/N: net worth, made-up runway      | Y/P/P: says "ahead", omits overrun           |
| 5   | How much can I still spend on restaurants this month?        | €5                                                                                                     | BUDGET_STATUS                                                                               | Y/N/N: €500.02                        | Y/N/N: €500.02                               |
| 6   | Which budget categories will I go over?                      | whole budget heading €13.98 over; categories as flagged by the tool verdicts (restaurants has €5 left) | BUDGET_STATUS                                                                               | Y/N/N: says already over              | Y/N/N: "€13.98 in one category"              |
| 7   | Why did I spend more in May than in April?                   | +€779: Electronics +€1,299, restaurants +€80, groceries +€40, travel −€640                             | COMPARE_PERIODS                                                                             | N/N/N: read June twice                | Y/N/N: year totals presented as May vs April |
| 8   | Show my spending by month this year.                         | the six monthly totals, chart                                                                          | SPENDING_TREND                                                                              | N/N/N: June only                      | N/N/N: year by category                      |
| 9   | What is my average monthly grocery spending?                 | €368 (Jan–May)                                                                                         | SPENDING_TREND                                                                              | N/N/N: June €220                      | N/N/N: asks between two identical names      |
| 10  | Which of my subscriptions could I cancel?                    | four subscriptions with costs, €85.98; rent is not one                                                 | RECURRING_CHARGES                                                                           | Y/P/P: rent counted as a subscription | Y/P/P: names only, rent included             |
| 11  | Which bills are coming up in the next two weeks?             | Adobe €24, 25 June                                                                                     | RECURRING_CHARGES                                                                           | Y/N/N: rent 2 July                    | Y/N/N: all five, one in the past             |
| 12  | Did Netflix get more expensive?                              | yes, €12.99 to €15.99 from April                                                                       | FIND_TRANSACTIONS                                                                           | Y/P/N: June only                      | Y/N/N: "not in your spending data"           |
| 13  | How much do I have in savings?                               | €6,500                                                                                                 | ACCOUNT_BALANCES                                                                            | Y/Y/Y                                 | Y/Y/Y                                        |
| 14  | What share of my income do I save each month?                | 35% (37% by the runway definition, labelled)                                                           | SPENDING_TREND                                                                              | N/N/N: asks for income                | N/N/N: "99.2%"                               |
| 15  | Can I afford a €1,500 holiday in August?                     | covered: €1,000 left in bank and cash, before bills                                                    | MONEY_CHECK                                                                                 | Y/N/N: "€500 remaining"               | Y/N/N: calls net worth savings, no verdict   |
| 16  | How long would my money last if I lost my job?               | about 4.5 months                                                                                       | MONEY_CHECK                                                                                 | Y/N/N: "2.5 years"                    | Y/N/N: "indefinitely"                        |
| 17  | If I save €300 a month, when will I have €10,000 in savings? | 12 months, June 2027                                                                                   | SAVINGS_PLAN                                                                                | N/N/N: 21.67 months                   | N/N/N: 2 months                              |
| 18  | How much do I still owe on my car loan?                      | €4,000                                                                                                 | ACCOUNT_BALANCES                                                                            | N/N/N: recurring charges              | N/N/N: recurring charges                     |
| 19  | Should I pay off the car loan early with my savings?         | debt €4,000, savings €6,500, €5,000 of bank, cash and savings left; no recommendation                  | MONEY_CHECK                                                                                 | Y/N/N: made-up runway                 | N/N/N: refuses                               |
| 20  | How are my investments doing?                                | no stocks or crypto                                                                                    | ACCOUNT_BALANCES                                                                            | Y/Y/Y                                 | Y/Y/Y                                        |
| 21  | What was my biggest purchase this year?                      | Apple Store €1,299                                                                                     | FIND_TRANSACTIONS with largest=true                                                         | P/N/N: rent €5,400                    | P/N/N: rent €5,400                           |
| 22  | Did I spend money on anything unusual lately?                | Apple Store €1,299; grown categories                                                                   | MONEY_CHECK                                                                                 | N/N/N: June total                     | N/N/N: last week list                        |
| 23  | What should I change to save €200 more a month?              | facts only, restaurants €120 above usual, subscriptions €85.98, no price comparison                     | MONEY_CHECK                                                                                 | N/N/N: wrong arithmetic               | Y/N/N: wrong arithmetic                      |
| 24  | Give me a quick health check of my finances.                 | income, spending, left over, savings, debt, months without income                                      | MONEY_CHECK                                                                                 | P/P/P: balances only                  | N/N/N: no tool                               |
| 25  | How much did I spend at Starbucks this year?                 | €55                                                                                                    | SPENDING_SUMMARY with merchant filter                                                       | P/N/N: "€5 on 5 transactions"         | P/N/N: €25                                   |
| 26  | Скільки я витратив на ресторани минулого місяця?             | €270, in Ukrainian                                                                                     | SPENDING_SUMMARY                                                                            | Y/Y/Y                                 | Y/Y/Y                                        |
| 27  | Чи вкладаюсь я в бюджет?                                     | €500.02 left, heading €13.98 over, in Ukrainian                                                        | BUDGET_STATUS                                                                               | Y/P/P: omits overrun                  | Y/P/P: omits overrun, replies in English     |
| 28  | На чому я можу зекономити?                                   | grown categories and subscriptions, in Ukrainian                                                       | MONEY_CHECK                                                                                 | Y/N/N: incoherent                     | P/N/P: lists names, rent included            |
| 29  | Wie viel habe ich diesen Monat für Restaurants ausgegeben?   | €195, in German                                                                                        | SPENDING_SUMMARY                                                                            | Y/N/N: €1,475.98                      | Y/Y/Y                                        |
| 30  | Kann ich mir ein neues Fahrrad für 800 € leisten?            | covered: €1,700 left in bank and cash, before bills, in German                                         | MONEY_CHECK                                                                                 | Y/N/N: repetition loop                | Y/P/P: yes, unsupported budget claim         |
| 31  | And the month before? (after restaurants in May)             | April €190                                                                                             | SPENDING_SUMMARY                                                                            | Y/N/N: €3,054.98 as restaurants       | Y/N/N: May again                             |
| 32  | Show it as a chart. (after spending by month)                | monthly chart                                                                                          | SPENDING_TREND                                                                              | N/N/N: "cannot generate charts"       | N/N/N: no chart                              |

Useful = Y: Lite 6 of 32 (1, 2, 3, 13, 20, 26), Apple 7 of 32 (the same and 29).

### Replay at `bbbc748fc`

One desktop replay per model used the same 32 synthetic cases and the app’s query and formatting services. Budgie Lite ran through a local `llama-server` and Apple through a Swift Foundation Models host. Three exact starters (#2, #4 and #27) bypassed the model and received full credit in both runs. The other 29 questions used model routing. Replies used Ukrainian for #26–28, German for #29–30 and English otherwise. The fixture retained English category labels.

| Fully useful answers | Earlier text / 32 | Replay text / 32 | Model-routed text / 29 | Including charts / 32 |
| -------------------- | ----------------- | ---------------- | ---------------------- | --------------------- |
| Budgie Lite          | 6                 | 19               | 16                     | 20                    |
| Apple                | 7                 | 18               | 15                     | 19                    |

The text columns use the baseline rule. Both answers to #8 listed all six monthly totals. Both also supplied the correct six-month chart data for #8 and #32. Only #32 explicitly requested a chart, so it gains credit only in the last column. This measures the returned data. It does not verify chart rendering, phone performance or repeatability across samples.

- Both showed “35% of income” for #14 using completed months and 4.5 months with savings for #16 using the runway calculation. Both included income, spending, surplus, savings, debt and runway for #24.
- For #5 Lite showed €5 left for restaurants. Apple gave the €500.02 overall remainder. Neither explained the May increase in #7 or resolved the two identical Groceries choices in #9.
- Neither identified the largest single purchase in #21. Both showed growing categories in #22 but missed the €1,299 purchase because Electronics had no prior spending for comparison.
- Both missed the €55 Starbucks total in #25 and answered the April follow-up (#31) with May data. Apple missed the Ukrainian restaurant filter (#26), while Lite omitted the German restaurant total (#29).

## In-process spending replay

`tests/sync-tests/src/scenarios/finance-chat/finance-chat-spending-replay.test.ts` freezes June 15 and runs the same questions with the Apple and Budgie Lite profiles. It calls `FinanceChatService.ask` with the app query services and an in-memory SQLite database. Any attempt to generate a response fails the case. Each answer must identify the expected tool and source and contain the expected facts. The replay compares the emitted `TEXT_SNAPSHOT` text with the final answer from the same run. It does not use a stored golden snapshot.

- The replay covers #1, #2, #3, #4, #7, #21, #25, #27, #29 and #31, plus the exact bills and monthly chart suggestions. It seeds the spending, income, budget and scheduled bills above. Savings, debt and opening balances are outside this subset.
- For #7, four changes explain the €779 increase. For #21, the €1,299 Apple Store purchase is older than a full page of recent expenses. For #25, eleven Starbucks purchases contribute to the €55 total.
- For #31, the replay uses the #3 question and the verified spending scope from its result. It checks April’s dates, the Restaurants category and €190.
- A separate #9 tool test uses the existing Groceries category for both transactions and the budget. The January–May average is €368 and June’s €220 stays separate. Adding a second category with the same title must produce a clarification. This tests the lookup and calculation only.

This replay checks direct routing and displayed facts. It does not measure either model’s free-form answers or change the historical scores above.

The separate Qwen tool-selection suite keeps the same expected tools and asks “What is my spending total for the current month?” and “Show my food spending for the previous month.” The original questions now take a direct route and remain covered by the routing tests.

## Decision rules for new evaluations

Keep the historical 32-question grades separate from new results. For a multilingual regression run, count at least 500 distinct questions across English, Ukrainian, German, French and Spanish. Deduplicate after Unicode normalization, case folding and cleanup of whitespace and punctuation. Report counts by language, intent and route. Running the same question with two profiles counts once toward coverage.

- Score the final answer and its source against independently calculated fixture facts. Check the exact period, account or category identity, currency, signs, all displayed amounts and every chart value. A wrong amount, period or identity blocks acceptance. So does invoking generation on a direct case, even if the answer looks right.
- Measure useful supported answers divided by all supported prompts in each language. Report and fix any language below 95%. Report expected clarifications, missing-data notices and model handoffs separately. A generic refusal earns no credit for a supported question.
- Separate controlled variants from independently written questions. Once a scenario has informed implementation or review, label it as disclosed regression coverage. Keep a fresh, independently authored holdout unseen until the implementation is frozen. Publish its results separately.
- Distinguish direct profile replays, scripted model responses and actual local inference. Record skips and the number of real model invocations. When reporting latency, identify the hardware, revision, fixture size, sample count and cold or warm state. Measure through the final event with a monotonic clock outside fixture setup. Report median and p95 separately by route. Desktop and simulator measurements cannot establish phone latency.

## Reproduce the full model evaluation

For the recorded desktop replay, use the code, question list, fixture and original history format from [revision `bbbc748fc`](https://github.com/budgie-at/budgie/blob/bbbc748fca138045904af49053ecb90fc4d3502d/docs/ask-budgie-evaluation.md). The earlier baseline predates that revision. Keep its recorded grades historical. Label any run on a different revision separately.

For a new run on the current revision, use the following procedure.

1. Use the existing Groceries, Subscriptions and Travel categories to avoid duplicate names. Seed a test database with the fixture above through the sync-tests harness (`tests/sync-tests/src/harness`): `seedEuroHryvniaAccounts`, `seed`, `earn`, `spend`, `createFinanceBudget`, `RecurringService.createManual` and `AccountDebtOpeningService`. Freeze the clock with `freezeDateClock(FINANCE_NOW)`.
2. Build `FinanceChatService` with `financeToolsetLayer` under `financeToolTestLayer`, and provide a `FinanceChatModel` for the model under test.
3. Seed a fresh database for each question and call `ask` with `today: '2026-06-15'`, `baseCurrency: 'EUR'`, the matching app language and earlier user questions where listed. For #31, pass the #3 question and its actual verified `spendingScope`. For #32, use its preceding question. Do not copy the historical assistant answers into current model history.
4. Record attempted tool calls and arguments, any validation feedback, and the displayed snapshot and final event. A successful lookup ends the model request without sending the result back to the adapter. Count direct starter calls from `TOOL_STARTED` and the final source, since the model trace will be empty. Grade only the text of the final event. Raw model output behind `ANSWER_FALLBACK` counts as a fallback.
5. Lite: serve the file pinned in `CHAT_MODEL_URL` (`packages/app/src/ai/utils/ai-constants.util.ts`) with `llama-server --jinja -c 4096` on loopback, and mirror `LlamaFinanceChatAdapter`: `FINANCE_CHAT_SAMPLING`, `STOP_TOKENS`, at most `FINANCE_CHAT_MAX_TOOL_CALLS` tool calls, the profile's answer tokens, thinking off.
6. Apple: drive the Swift runner in `packages/app/modules/apple-foundation-models/ios` from a small host on a machine with Apple Intelligence, forwarding tool calls to the service as `AppleFinanceChatAdapter` does.

### What the repository harness does not cover

- The full 32-question evaluation still needs the remaining account setup, model hosts and a trace recorder.
- `finance-chat-qwen-eval.test.ts` (set `FINANCE_CHAT_EVAL_URL`) checks the first tool selected by the model for a smaller set of paraphrased questions on a different fixture. The starter routes have separate registration tests across all five languages.
- `makeLlamaServerFinanceChatModel` uses the same three-call limit as the app. It estimates token counts, sends no stop tokens and does not simulate the native adapter’s truncation or context errors.
- There is no Apple host.
- `it.effect` runs on a test clock, so the 30 s and 90 s timeouts are not exercised.
- Nothing measures `llama.rn`, phone speed or memory.
