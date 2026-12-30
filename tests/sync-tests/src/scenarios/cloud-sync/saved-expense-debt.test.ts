import { makeTestDbLayer } from '@budgie-at/test-kit';
import { AccountDebtTypeEnum, AccountTypeEnum, Db } from '@budgie/contracts';
import { TransactionDebtSettlementService } from '@budgie/ledger';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { startWith } from '../../harness/cloud/merge-devices';
import { AMOUNT, EDITED_AMOUNT, byExternalId } from '../../harness/cloud/merge-edits';
import { queryRows } from '../../harness/cloud/share-harness';

import type { openDevice } from '../../harness/cloud/merge-devices';

const EXPENSE = 'tx-expense';
const DEBTS = `SELECT a.title || ' ' || (d.transaction_entry_id = e.id) AS value FROM debt_events d INNER JOIN accounts a ON a.id = d.debt_account_id
    LEFT JOIN transaction_entries e ON e.transaction_id = d.transaction_id WHERE d.deleted_at IS NULL`;

const edits = [
    { name: 'the comment', save: { comment: 'lunch' }, amount: AMOUNT },
    { name: 'the amount', save: { amounts: [7] }, amount: EDITED_AMOUNT },
    { name: 'the account', save: { account: 'mono-new' }, amount: AMOUNT },
    { name: 'the category', save: { category: 'Custom' }, amount: AMOUNT }
];
const cases = edits.flatMap(edit =>
    [true, false].flatMap(isEditOnPhone => [true, false].map(isPhoneFirst => ({ ...edit, isEditOnPhone, isPhoneFirst })))
);

const start = startWith(device => [
    device.bank(EXPENSE),
    device.openAccount('mono-new'),
    device.seed.category('Custom'),
    device.seed.account({ title: 'Bob', type: AccountTypeEnum.DEBT, debtType: AccountDebtTypeEnum.LENT })
]);

const lend = ({ database }: Pick<ReturnType<typeof openDevice>, 'database'>) =>
    Effect.gen(function* () {
        const [ids] = yield* queryRows<{ readonly transactionId: number; readonly debtAccountId: number }>(
            database,
            `SELECT ${byExternalId(EXPENSE)} AS transactionId, id AS debtAccountId FROM accounts WHERE title = 'Bob'`
        );

        yield* (yield* TransactionDebtSettlementService).attach(ids);
    }).pipe(Effect.provide(TransactionDebtSettlementService.layer), Effect.provideService(Db, database));

describe('cloud-sync/a debt on an expense that another device saves in the editor', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('debt', it => {
        it.effect.each(cases)(
            'every device has the debt after $name is saved elsewhere, on the phone $isEditOnPhone, phone first $isPhoneFirst',
            ({ save, amount, isEditOnPhone, isPhoneFirst }) =>
                Effect.gen(function* () {
                    const { phone, tablet, cloud, both, exchanged } = yield* start;
                    const [editor, lender] = isEditOnPhone ? [phone, tablet] : [tablet, phone];
                    const [leading, trailing] = isPhoneFirst ? [phone, tablet] : [tablet, phone];

                    cloud.isStrict = true;

                    yield* lend(lender);
                    yield* editor.save(EXPENSE, save, 60);
                    yield* leading.push;
                    yield* trailing.pull();
                    yield* exchanged({ balances: [-amount, AMOUNT] });
                    yield* both(device => Effect.map(device.column(DEBTS), debts => void expect(debts).toEqual(['Bob 1'])));

                    yield* editor.remove(EXPENSE);
                    yield* exchanged({ balances: [] });
                    yield* both(device => device.expectCount('debt_events WHERE deleted_at IS NULL', 0));
                })
        );
    });
});
