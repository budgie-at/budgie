import {
    AccountEntityTable,
    InstrumentEntityTable,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionEntryPositionRepository
} from '@budgie/contracts';
import { calculateInstrumentPosition } from '@budgie/market';
import * as AsyncResult from 'effect/reactivity/AsyncResult';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { databaseQueryFamily } from '../../@generic/utils/database-query-family.util';
import { sortUniqueNumbers } from '../../@generic/utils/sort-unique-numbers.util';

const instrumentPositionEntriesFamily = databaseQueryFamily(
    [TransactionEntryEntityTable, TransactionEntityTable, AccountEntityTable, InstrumentEntityTable],
    TransactionEntryPositionRepository,
    (transactionEntryPositionRepository, [instrumentIds, baseInstrumentId]: readonly [readonly number[], number]) =>
        transactionEntryPositionRepository.findInstrumentPositionEntriesByIds(instrumentIds, baseInstrumentId)
);

export const instrumentPositionEntriesAtom = ([instrumentIds, baseInstrumentId]: readonly [readonly number[], number]) =>
    instrumentPositionEntriesFamily([sortUniqueNumbers(instrumentIds), baseInstrumentId]);

export const useInstrumentPositionsQuery = (instrumentIds: readonly number[], baseInstrumentId: number, accountIds?: readonly number[]) => {
    const result = useLiveAtomValue(instrumentPositionEntriesAtom([instrumentIds, baseInstrumentId]));

    if (!AsyncResult.isSuccess(result) || instrumentIds.some(instrumentId => !result.value.has(instrumentId))) {
        return [];
    }

    return instrumentIds.map(instrumentId => calculateInstrumentPosition(result.value.get(instrumentId) ?? [], accountIds));
};
