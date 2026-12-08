import { AccountTypeEnum, convertToMicroUnits } from '@budgie/contracts';
import * as Effect from 'effect/Effect';

import { seed } from '../seed/seed';
import { seedLedgerBalance } from '../seed/seed-ledger-balance';

import { seedEuroHryvniaAccounts } from './seed-euro-hryvnia-accounts';

export const seedEuroHryvniaAccountsWithHidden = Effect.fnUntraced(function* () {
    const seeded = yield* seedEuroHryvniaAccounts();
    const hiddenAccount = yield* seed.account({
        title: 'Hidden',
        type: AccountTypeEnum.CASH,
        instrumentId: seeded.euro.id,
        isActive: false,
        includeInNetWorth: false
    });

    yield* seedLedgerBalance(seeded.euroAccount.id, convertToMicroUnits(100));
    yield* seedLedgerBalance(seeded.hryvniaAccount.id, convertToMicroUnits(1000));
    yield* seedLedgerBalance(hiddenAccount.id, convertToMicroUnits(5));

    return { ...seeded, hiddenAccount };
});
