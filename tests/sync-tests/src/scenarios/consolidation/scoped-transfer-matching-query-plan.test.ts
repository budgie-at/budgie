import { ConsolidationCandidateRepository } from '@budgie/consolidation';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { explainQueryPlan } from '../../harness';

import type { Db } from '@budgie/contracts';

const SCOPE = {
    operatedAtFrom: new Date('2025-01-01T00:00:00Z'),
    operatedAtTo: new Date('2026-05-20T00:00:00Z'),
    transactionIds: [1]
};
const WHOLE_SCOPE_INDEX = 'transactions_operated_at_idx';
const LEG_STEP_PATTERN = /^(?:SCAN|SEARCH) \w*(?:expense|income)_(?:entry|tx) /u;
const EXPENSE_DATE_SEARCH = 'USING INDEX transactions_visible_type_operated_idx (type=? AND operated_at>? AND operated_at<?)';
const ENTRY_BY_TRANSACTION_SEARCH = 'USING INDEX transaction_entries_live_transaction_account_amount_idx (transaction_id=?';

const explainScoped = (
    finder: 'findIbanBridgeChainTransferCandidates' | 'findIbanBridgeTransferCandidates' | 'findTransferPairCandidates'
) =>
    Effect.gen(function* () {
        const repository = yield* ConsolidationCandidateRepository;
        const candidates: Effect.Effect<unknown, unknown, Db> = repository[finder](SCOPE);
        const plan = yield* explainQueryPlan(candidates);

        return plan.filter(detail => LEG_STEP_PATTERN.test(detail));
    }).pipe(Effect.provide(ConsolidationCandidateRepository.layer));

describe('consolidation/scoped-transfer-matching-query-plan', () => {
    it.effect.each([
        ['findTransferPairCandidates', 'expense_tx', ['expense_entry', 'income_entry']],
        ['findIbanBridgeTransferCandidates', 'expense_tx', ['expense_entry', 'income_entry']],
        [
            'findIbanBridgeChainTransferCandidates',
            'source_expense_tx',
            ['source_expense_entry', 'bridge_income_entry', 'bridge_expense_entry', 'target_income_entry']
        ]
    ] as const)('%s starts from the scoped expenses and never reads the whole import range per expense', ([finder, expense, entries]) =>
        Effect.gen(function* () {
            const plan = yield* explainScoped(finder);

            expect(plan[0]).toBe(`SEARCH ${expense} ${EXPENSE_DATE_SEARCH}`);
            expect(plan.filter(detail => detail.includes(WHOLE_SCOPE_INDEX))).toEqual([]);
            expect(
                entries.filter(entry => !plan.some(detail => detail.startsWith(`SEARCH ${entry} ${ENTRY_BY_TRANSACTION_SEARCH}`)))
            ).toEqual([]);
        })
    );
});
