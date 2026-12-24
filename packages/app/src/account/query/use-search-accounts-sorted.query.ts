import { AccountBalanceEntityTable, AccountEntityTable, AccountRepository, InstrumentEntityTable } from '@budgie/contracts';
import * as AsyncResult from 'effect/reactivity/AsyncResult';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { databaseQueryFamily } from '../../@generic/utils/database-query-family.util';
import { sortUniqueStrings } from '../../@generic/utils/sort-unique-strings.util';

import type { NormalizedAccountFilterKeyInterface } from '../interface/normalized-account-filter-key.interface';
import type { AccountFilterInterface } from '@budgie/contracts';

const normalizeAccountFilterKey = (filter?: AccountFilterInterface): NormalizedAccountFilterKeyInterface => ({
    debtType: filter?.debtType ?? null,
    excludeAccountId: filter?.excludeAccountId ?? null,
    excludeTypes: isNotEmptyArray(filter?.excludeTypes) ? sortUniqueStrings(filter.excludeTypes) : null,
    includeTypes: isNotEmptyArray(filter?.includeTypes) ? sortUniqueStrings(filter.includeTypes) : null,
    onlyActive: filter?.onlyActive === true
});

const denormalizeAccountFilterKey = (key: NormalizedAccountFilterKeyInterface): AccountFilterInterface => ({
    ...(isDefined(key.debtType) && { debtType: key.debtType }),
    ...(isDefined(key.excludeAccountId) && { excludeAccountId: key.excludeAccountId }),
    ...(isDefined(key.excludeTypes) && { excludeTypes: [...key.excludeTypes] }),
    ...(isDefined(key.includeTypes) && { includeTypes: [...key.includeTypes] }),
    ...(key.onlyActive && { onlyActive: true })
});

const searchAccountsSortedFamily = databaseQueryFamily(
    [AccountEntityTable, InstrumentEntityTable, AccountBalanceEntityTable],
    AccountRepository,
    (accountRepository, [search, filterKey]: readonly [string, NormalizedAccountFilterKeyInterface]) =>
        accountRepository.findBySearchQuerySortedByBalance(search, denormalizeAccountFilterKey(filterKey))
);

export const searchAccountsSortedAtom = ([search, filter]: readonly [string, AccountFilterInterface]) =>
    searchAccountsSortedFamily([search, normalizeAccountFilterKey(filter)]);

export const useSearchAccountsSortedQuery = (search = '', filter?: AccountFilterInterface) => {
    const result = useLiveAtomValue(searchAccountsSortedAtom([search, filter ?? {}]));

    if (AsyncResult.isInitial(result)) {
        return { isLoading: true, accounts: [] };
    }

    return { isLoading: false, accounts: AsyncResult.getOrElse(result, () => []) };
};
