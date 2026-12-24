import { AccountTypeEnum, CurrencyEnum, SettingsEntityTable } from '@budgie/contracts';
import * as Effect from 'effect/Effect';

import { requireInstrument } from '../db/require-instrument';
import { upsertCurrencyRate } from '../db/upsert-currency-rate';
import { testDb } from '../scenario/test-db';
import { seed } from '../seed/seed';

export const seedEuroHryvniaAccounts = Effect.fnUntraced(function* () {
    const euro = yield* requireInstrument(CurrencyEnum.EUR);
    const hryvnia = yield* requireInstrument(CurrencyEnum.UAH);

    yield* testDb.update(SettingsEntityTable).set({ defaultInstrumentId: euro.id });
    yield* upsertCurrencyRate(CurrencyEnum.UAH, CurrencyEnum.EUR, 0.02);

    const euroAccount = yield* seed.account({ title: 'Main card', type: AccountTypeEnum.BANK, instrumentId: euro.id });
    const hryvniaAccount = yield* seed.account({ title: 'Hryvnia wallet', type: AccountTypeEnum.BANK, instrumentId: hryvnia.id });

    return { euro, hryvnia, euroAccount, hryvniaAccount };
});
