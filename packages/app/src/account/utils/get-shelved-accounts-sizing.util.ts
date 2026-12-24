import { GROUPED_LIST_SIZING } from '../../@generic/constant/grouped-list-sizing.constant';

import type { LegendListSizingInterface } from '../../@generic/interface/legend-list-sizing.interface';
import type { AccountWithInstrumentEntityInterface } from '@budgie/contracts';

export const getShelvedAccountsSizing = (shelvedCount: number): LegendListSizingInterface<AccountWithInstrumentEntityInterface> => ({
    ...GROUPED_LIST_SIZING,
    getItemType: (_account, index) => {
        if (index < shelvedCount) {
            return 'shelved';
        }

        return index === shelvedCount ? 'automatic-first' : 'automatic';
    }
});
