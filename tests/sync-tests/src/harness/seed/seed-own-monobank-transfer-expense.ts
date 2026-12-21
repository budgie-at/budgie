import { AccountEntityTable, ExternalSourceEnum } from '@budgie/contracts';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { testDb } from '../scenario/test-db';

import { seed } from './seed';

export const seedOwnMonobankTransferExpense = (operatedAt: Date) =>
    Effect.gen(function* () {
        const integration = yield* seed.bankIntegration({ provider: ExternalSourceEnum.MONOBANK, label: 'Коваленко Олена' });
        const source = yield* seed.account();
        const target = yield* seed.account({ externalId: 'fixture-mono-id', title: 'Monobank Black •2468' });
        yield* testDb.update(AccountEntityTable).set({ integrationId: integration.id }).where(eq(AccountEntityTable.id, target.id));
        const expense = yield* seed.bankPairExpense({ operatedAt, externalId: 'outgoing' }, { accountId: source.id, amount: 50_000_000 });
        yield* seed.updateTransaction(expense.id, { title: 'Зі своєї картки *2468', externalSource: ExternalSourceEnum.MONOBANK });

        return { source, target, expense, integration };
    });
