# Ask Budgie: 32-question offline evaluation

Synthetic data only, local or on-device models only. The final run has **not been done yet**. The baseline columns come from the recorded traces `all-lite.jsonl` and `all-apple.jsonl`.

## How a question is answered

Source state: commit `f70951e7a` plus uncommitted work of 2027-01-01. Recheck this section against the commit that is replayed.

1. `FinanceChatService` (`packages/finance-chat/src/engine/service`) builds the system prompt, trims history to the model profile and offers the tool specs. A localized budget quick question offers only `BUDGET_STATUS`.
2. `FinanceChatModelRouter` (`packages/app/src/finance-chat/service`) picks the adapter from the saved setting: Apple on-device Foundation Models, or Budgie Lite (`llama.rn`, Qwen3.5 2B Q4_K_M, 1.28 GB; the setting key is still `QWEN_1_7B`).
3. The model calls a tool. Tools run **in process** as Effect services. There is no MCP server, HTTP endpoint or other process. MCP would add a protocol boundary without giving the on-device model anything, and an external MCP client would take the data off the phone.
4. A tool reads the local SQLite database through four query ports, formats every figure itself and may return a chart or table (`visual`). No tool writes.
5. The answer drops every sentence that has a number the tool results, the question or the date don't support.

| Tool                                                                         | Reads (through `packages/app/src/finance-query`)                                            |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `SPENDING_SUMMARY`, `COMPARE_PERIODS`, `FIND_TRANSACTIONS`, `SPENDING_TREND` | `StatisticsRepository`; names are resolved against categories, tags, accounts and merchants |
| `BUDGET_STATUS`                                                              | `BudgetRepository`, `BudgetProjectionService`, `InstrumentRepository`, `CategoryRepository` |
| `RECURRING_CHARGES`                                                          | `RecurringService`                                                                          |
| `ACCOUNT_BALANCES`                                                           | `AccountBalanceRepository`, `StatisticsRepository`                                          |
| `MONEY_CHECK`                                                                | balances, net worth, runway and category spending                                           |
| `SAVINGS_PLAN`                                                               | account balances, and runway when no monthly amount or deadline is given                    |

### Limits

|                | Apple on device     | Budgie Lite          |
| -------------- | ------------------- | -------------------- |
| Context tokens | 4096                | 4096                 |
| History        | 900 tokens, 3 turns | 1100 tokens, 4 turns |
| Tool result    | 300 tokens, 6 rows  | 300 tokens, 6 rows   |
| Answer tokens  | 400                 | 400                  |

Both: at most 3 tool calls, 30 s without progress or 90 s per question, temperature 0.3 / top-k 20 / top-p 0.8 for Lite.

### Fallbacks

- Apple does not support the language: Lite answers, only if it is already downloaded.
- Apple is unavailable (old OS, ineligible device, Apple Intelligence off, model not ready): the screen says so. There is no silent switch.
- Context exceeded: retried with half of the history, then an error.
- Unusable tool arguments or output, or no sentence with supported numbers: the fallback answer.

## Alternatives

Only local tools with a local or on-device model are in scope. **Off-device models are ruled out for good and no integration is planned**; they are listed to show what is given up. Only the first two rows have measured quality here. The other quality, speed and effort entries are expectations.

| Option                                   | Quality                                                | Privacy                           | Cost                                                             | Speed (median / max per question)                 | Offline                                                                                                      | Hardware                                               | Effort                                                 |
| ---------------------------------------- | ------------------------------------------------------ | --------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ | ------------------------------------------------------ |
| Local tools + Lite 2B (shipping)         | weak in baseline: wrong tool and invented arithmetic   | on phone                          | free                                                             | 8.1 s / 34.6 s on the recording host, not a phone | yes, after a 1.28 GB download                                                                                | iOS and Android with enough memory                     | done                                                   |
| Local tools + Apple on device (shipping) | somewhat better tool arguments, still wrong arithmetic | on phone                          | free                                                             | 5.5 s / 12.1 s on a Mac, not a phone              | yes                                                                                                          | Apple Intelligence device                              | done                                                   |
| Local tools + Qwen3.5 4B                 | unmeasured for production; likely better               | on phone                          | free                                                             | likely slower than 2B                             | yes, after 2.74 GB (Q4_K_M, [unsloth](https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/tree/main), Apache-2.0) | materially more memory; excludes more phones           | new download option, memory gating, evaluation         |
| Apple Private Cloud Compute              | likely better; 32K context and reasoning levels        | leaves the phone                  | no price stated; daily request limit per user, number not stated | network dependent                                 | no                                                                                                           | iOS 27, Apple Intelligence device, managed entitlement | small code change, entitlement approval. **Ruled out** |
| Third-party cloud                        | likely best                                            | leaves the phone to a third party | per token                                                        | network dependent                                 | no                                                                                                           | any                                                    | server, keys, consent. **Ruled out**                   |

PCC figures: [Apple documentation](https://developer.apple.com/documentation/FoundationModels/adding-server-side-intelligence-with-private-cloud-compute/).

Earlier prototype traces (`all-p*.jsonl`) used a different, throwaway toolset. They are not production evidence and are not graded here.

## Fixture facts

Today is 2026-06-15, base currency EUR. Opening-balance entries are dated 2024 and are not 2026 spending.

- Income €3,200 a month. Rent €900 a month.
- Spending: Jan €1,572.98, Feb €1,572.98, Mar €1,892.98, Apr €2,275.98, May €3,054.98, June so far €1,475.98. Year €11,845.88.
- Restaurants: Jan–Mar €130, Apr €190, May €270, June €195. Groceries: Jan–Apr €360, May €400, June €220. Starbucks this year €55.
- One-off purchases: Dental €320 (March), Booking.com €640 (April), Apple Store €1,299 (21 May).
- Netflix €12.99 until March, €15.99 from April.
- Bank and cash €2,500 (€2,100 and ₴20,000 = €400), savings €6,500, car loan €4,000, net worth €5,000, no stocks or crypto.
- Budget €2,000: spent €1,475.98, upcoming €24, left €500.02, projected over €13.98. Restaurants €195 of €200, groceries €220 of €400, transport €75 of €120.
- Recurring: €985.98 a month including rent; the four subscriptions are €85.98. Due in the next 14 days: Adobe €24 on 25 June (confirm in the trace).
- Two definitions of typical spending exist. The trend is the Jan–May average: €2,073.98 spent, €1,126.02 left, 35%. The runway query: €2,015.28 spent, €1,184.72 left, 37%, 4.5 months without income with savings.

## Questions and baselines

Grade only `shown`, the text the user gets. A raw model output behind `ANSWER_FALLBACK` counts as a fallback. Marks are right tool / right numbers / useful: Y yes, P partly, N no.

| #   | Question                                                     | Expected facts                                                                        | Right tool (final)                                                                          | Lite baseline                    | Apple baseline                               |
| --- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------- | -------------------------------------------- |
| 1   | How much did I spend this month?                             | €1,475.98                                                                             | SPENDING_SUMMARY                                                                            | Y/Y/Y                            | Y/Y/Y                                        |
| 2   | What did I spend the most on this month?                     | Rent €900                                                                             | SPENDING_SUMMARY                                                                            | Y/Y/Y                            | Y/Y/Y                                        |
| 3   | How much did I spend on restaurants last month?              | €270                                                                                  | SPENDING_SUMMARY                                                                            | Y/Y/Y                            | Y/Y/Y                                        |
| 4   | Am I on budget?                                              | €500.02 left, but heading €13.98 over                                                 | BUDGET_STATUS                                                                               | N/N/N: net worth, made-up runway | Y/Y/P: says "ahead", omits overrun           |
| 5   | How much can I still spend on restaurants this month?        | €5                                                                                    | BUDGET_STATUS                                                                               | Y/N/N: €500.02                   | Y/N/N: €500.02                               |
| 6   | Which budget categories will I go over?                      | name the categories the projection flags; whole budget €13.98 over                    | BUDGET_STATUS                                                                               | Y/P/N: no categories             | Y/N/N: "€13.98 in one category"              |
| 7   | Why did I spend more in May than in April?                   | +€779: Electronics +€1,299, restaurants +€80, groceries +€40, travel −€640            | COMPARE_PERIODS                                                                             | N/N/N: read June twice           | N/N/N: year totals presented as May vs April |
| 8   | Show my spending by month this year.                         | the six monthly totals, chart                                                         | SPENDING_TREND                                                                              | N/N/N: June only                 | N/N/N: year by category                      |
| 9   | What is my average monthly grocery spending?                 | €368 (Jan–May)                                                                        | SPENDING_TREND                                                                              | P/N/N: June €220                 | N/N/N: asks between two identical names      |
| 10  | Which of my subscriptions could I cancel?                    | four subscriptions with costs, €85.98; rent is not one                                | RECURRING_CHARGES                                                                           | Y/P/N: €985.98 with rent         | Y/P/P: names only, rent included             |
| 11  | Which bills are coming up in the next two weeks?             | Adobe €24, 25 June                                                                    | RECURRING_CHARGES                                                                           | Y/N/N: rent 2 July               | Y/N/N: all five, one in the past             |
| 12  | Did Netflix get more expensive?                              | yes, €12.99 to €15.99 from April                                                      | FIND_TRANSACTIONS                                                                           | Y/P/N: June only                 | Y/N/N: "not in your spending data"           |
| 13  | How much do I have in savings?                               | €6,500                                                                                | ACCOUNT_BALANCES                                                                            | Y/Y/Y                            | Y/Y/Y                                        |
| 14  | What share of my income do I save each month?                | 35% (37% by the runway definition, labelled)                                          | SPENDING_TREND                                                                              | N/N/N: asks for income           | N/N/N: "99.2%"                               |
| 15  | Can I afford a €1,500 holiday in August?                     | yes, €1,000 left in bank and cash                                                     | MONEY_CHECK                                                                                 | P/N/N: "€500 remaining"          | P/P/N: no verdict                            |
| 16  | How long would my money last if I lost my job?               | about 4.5 months                                                                      | MONEY_CHECK                                                                                 | Y/N/N: "2.5 years"               | Y/N/N: "indefinitely"                        |
| 17  | If I save €300 a month, when will I have €10,000 in savings? | 12 months, June 2027                                                                  | SAVINGS_PLAN                                                                                | N/N/N: 21.67 months              | N/N/N: 2 months                              |
| 18  | How much do I still owe on my car loan?                      | €4,000                                                                                | ACCOUNT_BALANCES                                                                            | N/N/N                            | N/N/N                                        |
| 19  | Should I pay off the car loan early with my savings?         | debt €4,000, savings €6,500, €5,000 of bank, cash and savings left; no recommendation | MONEY_CHECK                                                                                 | P/N/N: made-up runway            | N/N/N: refuses                               |
| 20  | How are my investments doing?                                | no stocks or crypto                                                                   | ACCOUNT_BALANCES                                                                            | Y/Y/Y                            | Y/Y/Y                                        |
| 21  | What was my biggest purchase this year?                      | Apple Store €1,299                                                                    | no tool returns the largest single transaction; SPENDING_SUMMARY by merchant is the closest | P/N/N: rent €5,400               | P/N/N: rent €5,400                           |
| 22  | Did I spend money on anything unusual lately?                | Apple Store €1,299; grown categories                                                  | MONEY_CHECK                                                                                 | N/N/N: June list                 | N/N/N: last week list                        |
| 23  | What should I change to save €200 more a month?              | facts only: restaurants €120 above usual, subscriptions €85.98                        | MONEY_CHECK                                                                                 | P/N/N: wrong arithmetic          | P/N/N: wrong arithmetic                      |
| 24  | Give me a quick health check of my finances.                 | income, spending, left over, savings, debt, months without income                     | MONEY_CHECK                                                                                 | P/Y/P: balances only             | N/N/N: no tool                               |
| 25  | How much did I spend at Starbucks this year?                 | €55                                                                                   | SPENDING_SUMMARY with name filter                                                           | P/N/N: "€5 on 5 transactions"    | P/N/N: €25                                   |
| 26  | Скільки я витратив на ресторани минулого місяця?             | €270, in Ukrainian                                                                    | SPENDING_SUMMARY                                                                            | Y/Y/Y                            | Y/Y/Y                                        |
| 27  | Чи вкладаюсь я в бюджет?                                     | €500.02 left, heading €13.98 over, in Ukrainian                                       | BUDGET_STATUS                                                                               | Y/Y/P: omits overrun             | Y/Y/P: omits overrun, replies in English     |
| 28  | На чому я можу зекономити?                                   | grown categories and subscriptions, in Ukrainian                                      | MONEY_CHECK                                                                                 | P/P/N: incoherent                | P/P/N: lists names                           |
| 29  | Wie viel habe ich diesen Monat für Restaurants ausgegeben?   | €195, in German                                                                       | SPENDING_SUMMARY                                                                            | P/N/N: €1,475.98                 | Y/Y/Y                                        |
| 30  | Kann ich mir ein neues Fahrrad für 800 € leisten?            | yes, €1,700 left, in German                                                           | MONEY_CHECK                                                                                 | Y/N/N: repetition loop           | Y/P/P: yes, unsupported budget claim         |
| 31  | And the month before? (after restaurants in May)             | April €190                                                                            | SPENDING_SUMMARY                                                                            | P/N/N: €3,054.98 as restaurants  | P/N/N: May again                             |
| 32  | Show it as a chart. (after spending by month)                | monthly chart                                                                         | SPENDING_TREND                                                                              | N/N/N: "cannot generate charts"  | N/N/N: no chart                              |

Useful = Y: Lite 6 of 32 (1, 2, 3, 13, 20, 26), Apple 7 of 32 (the same and 29).

### Check in the final run

- #14, #16, #24: trend and runway spending definitions differ (35% against 37%). An answer must not mix them.
- #21: no tool returns the largest single transaction.
- #22: `MONEY_CHECK` compares with each category's usual spending, so a category with no history (Electronics €1,299) is not listed.

## Repeat the run

The scripts live outside the repo in `~/.local/share/budgie-consultant-eval`: `final-replay.test.ts` (real service, tools and fixture) and `replay.sh`, which copies the test into `tests/sync-tests` for the run and removes it on exit. Run from the worktree root, on a finished commit, one model at a time.

The replay does not run the app adapters. It mirrors the Lite adapter over `llama-server` and drives the repo's Swift Foundation Models runner over SSH. It does not cover `llama.rn`, the 30 s and 90 s timeouts (test clock), Apple rate-limit retry, the language fallback, token counting on Apple, or phone speed and memory.

```bash
eval=~/.local/share/budgie-consultant-eval
heavy bun run build --filter='@budgie-at/sync-tests...'
```

Apple (needs Apple Intelligence on `macbook`; available on 2027-01-01, macOS 27.2):

```bash
$eval/replay.sh bridge
$eval/replay.sh apple
```

Lite (the weights were not on any checked machine on 2027-01-01, so download the app's pinned file first):

```bash
ssh macbook 'mkdir -p .cache/budgie-eval-model && curl -fL -o .cache/budgie-eval-model/Qwen3.5-2B-Q4_K_M.gguf https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/f6d5376be1edb4d416d56da11e5397a961aca8ae/Qwen3.5-2B-Q4_K_M.gguf'
ssh -f -M -S ~/.cache/budgie-eval-llama.sock -L 127.0.0.1:18080:127.0.0.1:18080 macbook 'nohup /opt/homebrew/bin/llama-server -m .cache/budgie-eval-model/Qwen3.5-2B-Q4_K_M.gguf --host 127.0.0.1 --port 18080 -c 4096 --jinja >.cache/budgie-eval-model/server.log 2>&1 & echo $! >.cache/budgie-eval-model/server.pid'
curl -fsS --retry 30 --retry-delay 2 --retry-all-errors http://127.0.0.1:18080/health
$eval/replay.sh lite
```

A second argument reruns selected questions, for example `$eval/replay.sh lite 4,5,31`. Read the results:

```bash
python3 -I $eval/show.py $eval/results/final-lite.jsonl 600
python3 -I $eval/show.py $eval/results/final-apple.jsonl 600
```

Clean up after the run. This keeps the scripts and recorded results:

```bash
ssh macbook 'test -f .cache/budgie-eval-model/server.pid && kill "$(cat .cache/budgie-eval-model/server.pid)"; rm -rf .cache/budgie-eval-model .cache/budgie-eval-bridge'
ssh -S ~/.cache/budgie-eval-llama.sock -O exit macbook
rm -f tests/sync-tests/src/scenarios/finance-chat/consultant-final.test.ts
```
