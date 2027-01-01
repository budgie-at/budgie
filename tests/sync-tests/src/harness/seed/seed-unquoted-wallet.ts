import { AccountTypeEnum, InstrumentTypeEnum } from '@budgie/contracts';
import * as Effect from 'effect/Effect';

import { seed } from './seed';

export const seedUnquotedWallet = Effect.fnUntraced(function* () {
    const foreign = yield* seed.instrument({ code: 'XFX', name: 'Unquoted currency', type: InstrumentTypeEnum.FIAT });

    return yield* seed.account({ instrumentId: foreign.id, type: AccountTypeEnum.BANK });
});
