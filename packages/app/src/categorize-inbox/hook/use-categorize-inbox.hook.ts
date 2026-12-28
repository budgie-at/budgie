import { categorizeInboxEngineService, selectAcceptableAssignments } from '@budgie/categorization';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { startOfDay } from 'date-fns/startOfDay';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { useReducer } from 'react';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { useToday } from '../../@generic/hook/use-today.hook';
import { defaultInstrumentIdAtom } from '../../settings/constants/settings-atoms.constant';
import { atmCashWithdrawalTransactionIdsAtom, categorizeInboxClustersAtom } from '../constant/categorize-inbox-atoms.constant';
import { CategorizeInboxActionTypeEnum } from '../enum/categorize-inbox-action-type.enum';

import type { CategorizeInboxActionInterface } from '../interface/categorize-inbox-action.interface';
import type { CategorizeInboxClustersDataInterface } from '../interface/categorize-inbox-clusters-data.interface';
import type { CategorizeInboxDataInterface } from '../interface/categorize-inbox-data.interface';
import type { CategorizeInboxStateInterface } from '../interface/categorize-inbox-state.interface';
import type { CategorizeInboxStrategyInterface } from '../interface/categorize-inbox-strategy.interface';
import type { CategorizeInboxRowInterface } from '@budgie/categorization';
import type { TransactionFilterInterface } from '@budgie/contracts';

const EMPTY_CLUSTERS: CategorizeInboxClustersDataInterface = {
    rows: [],
    transactionIds: [],
    titleMatchedTransactionIds: [],
    clusters: []
};
const EMPTY_TRANSACTION_IDS: number[] = [];

const keepPresentTransactionIds = (transactionIds: Set<number>, rows: CategorizeInboxRowInterface[]): Set<number> => {
    const presentTransactionIds = new Set(rows.map(row => row.transactionId));
    const keptTransactionIds = new Set([...transactionIds].filter(transactionId => presentTransactionIds.has(transactionId)));

    return keptTransactionIds.size === transactionIds.size ? transactionIds : keptTransactionIds;
};

const setExclusion = (excluded: Set<number>, transactionIds: readonly number[], isExcluded: boolean): Set<number> =>
    isExcluded
        ? new Set([...excluded, ...transactionIds])
        : new Set([...excluded].filter(transactionId => !transactionIds.includes(transactionId)));

const reducer = (state: CategorizeInboxStateInterface, action: CategorizeInboxActionInterface): CategorizeInboxStateInterface => {
    if (action.type === CategorizeInboxActionTypeEnum.EXCLUSION_TOGGLED) {
        const excluded = new Set(state.excluded);

        if (!excluded.delete(action.transactionId)) {
            excluded.add(action.transactionId);
        }

        return { ...state, excluded };
    }
    if (action.type === CategorizeInboxActionTypeEnum.EXCLUSION_SET) {
        return { ...state, excluded: setExclusion(state.excluded, action.transactionIds, action.isExcluded) };
    }
    if (action.type === CategorizeInboxActionTypeEnum.TRANSACTIONS_HIDDEN) {
        return { ...state, hidden: new Set([...state.hidden, ...action.transactionIds]) };
    }
    if (action.type === CategorizeInboxActionTypeEnum.TRANSACTIONS_SHOWN) {
        return { ...state, hidden: new Set([...state.hidden].filter(transactionId => !action.transactionIds.includes(transactionId))) };
    }
    if (action.type === CategorizeInboxActionTypeEnum.ROWS_CHANGED) {
        return {
            ...state,
            rows: action.rows,
            hidden: keepPresentTransactionIds(state.hidden, action.rows),
            excluded: keepPresentTransactionIds(state.excluded, action.rows)
        };
    }

    return { ...state, session: action.session };
};

export const useCategorizeInbox = (
    filters: TransactionFilterInterface,
    { labelKind }: Pick<CategorizeInboxStrategyInterface, 'labelKind'>
): CategorizeInboxDataInterface => {
    const now = useToday();
    const defaultInstrumentId = useAtomValue(defaultInstrumentIdAtom);
    const clustersResult = useLiveAtomValue(categorizeInboxClustersAtom(labelKind, filters, startOfDay(now).getTime()));
    const isLoading = AsyncResult.isInitial(clustersResult);
    const { rows, transactionIds, titleMatchedTransactionIds, clusters } = AsyncResult.getOrElse(clustersResult, () => EMPTY_CLUSTERS);
    const cashWithdrawalResult = useLiveAtomValue(atmCashWithdrawalTransactionIdsAtom(transactionIds, titleMatchedTransactionIds));
    const [state, dispatch] = useReducer(reducer, {
        session: { placements: new Map(), clustersByKey: new Map(), peakRowCount: 0 },
        rows,
        hidden: new Set<number>(),
        excluded: new Set<number>()
    });
    const { session, hidden, excluded } = state;
    const { items, remainingCount, placements, clustersByKey } = categorizeInboxEngineService.placeClusters(
        clusters,
        session,
        hidden,
        defaultInstrumentId
    );
    const peakRowCount = Math.max(session.peakRowCount, transactionIds.length);

    if (state.rows !== rows) {
        dispatch({ type: CategorizeInboxActionTypeEnum.ROWS_CHANGED, rows });
    }

    if (
        !isLoading &&
        (placements !== session.placements || clustersByKey !== session.clustersByKey || peakRowCount !== session.peakRowCount)
    ) {
        dispatch({ type: CategorizeInboxActionTypeEnum.SESSION_SYNCED, session: { placements, clustersByKey, peakRowCount } });
    }

    return {
        isLoading,
        items,
        remainingCount,
        categorizedCount: Math.max(0, peakRowCount - remainingCount),
        acceptableAssignments: selectAcceptableAssignments(items, excluded),
        cashWithdrawalTransactionIds: new Set(AsyncResult.getOrElse(cashWithdrawalResult, () => EMPTY_TRANSACTION_IDS)),
        visibility: {
            excludedTransactionIds: excluded,
            includedRows: cluster => cluster.rows.filter(row => !excluded.has(row.transactionId)),
            toggleExcluded: transactionId => void dispatch({ type: CategorizeInboxActionTypeEnum.EXCLUSION_TOGGLED, transactionId }),
            setExcluded: (ids, isExcluded) =>
                void dispatch({ type: CategorizeInboxActionTypeEnum.EXCLUSION_SET, transactionIds: ids, isExcluded }),
            hideTransactions: ids => void dispatch({ type: CategorizeInboxActionTypeEnum.TRANSACTIONS_HIDDEN, transactionIds: ids }),
            showTransactions: ids => void dispatch({ type: CategorizeInboxActionTypeEnum.TRANSACTIONS_SHOWN, transactionIds: ids })
        }
    };
};
