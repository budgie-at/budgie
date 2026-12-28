import { categorizeInboxEngineService, selectAcceptableAssignments } from '@budgie/categorization';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { startOfDay } from 'date-fns/startOfDay';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { useReducer } from 'react';

import { isDefined } from '@rnw-community/shared';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { useToday } from '../../@generic/hook/use-today.hook';
import { defaultInstrumentIdAtom } from '../../settings/constants/settings-atoms.constant';
import { atmCashWithdrawalTransactionIdsAtom, categorizeInboxClustersAtom } from '../constant/categorize-inbox-atoms.constant';
import { CategorizeInboxActionTypeEnum } from '../enum/categorize-inbox-action-type.enum';

import type { CategorizeInboxActionInterface } from '../interface/categorize-inbox-action.interface';
import type { CategorizeInboxClustersDataInterface } from '../interface/categorize-inbox-clusters-data.interface';
import type { CategorizeInboxDataInterface } from '../interface/categorize-inbox-data.interface';
import type { CategorizeInboxPlacedInterface } from '../interface/categorize-inbox-placed.interface';
import type { CategorizeInboxStateInterface } from '../interface/categorize-inbox-state.interface';
import type { CategorizeInboxStrategyInterface } from '../interface/categorize-inbox-strategy.interface';
import type { CategorizeInboxClusterInterface, CategorizeInboxRowInterface } from '@budgie/categorization';
import type { TransactionFilterInterface } from '@budgie/contracts';

const EMPTY_CLUSTERS: Omit<CategorizeInboxClustersDataInterface, 'context'> = {
    rows: [],
    transactionIds: [],
    titleMatchedTransactionIds: [],
    clusters: []
};
const EMPTY_TRANSACTION_IDS: number[] = [];

const keepPresentTransactionIds = (transactionIds: Set<number>, rows: CategorizeInboxRowInterface[]): Set<number> => {
    const keptTransactionIds = new Set(rows.filter(row => transactionIds.has(row.transactionId)).map(row => row.transactionId));

    return keptTransactionIds.size === transactionIds.size ? transactionIds : keptTransactionIds;
};

const setExclusion = (excluded: Set<number>, transactionIds: readonly number[], isExcluded: boolean): Set<number> =>
    isExcluded
        ? new Set([...excluded, ...transactionIds])
        : new Set([...excluded].filter(transactionId => !transactionIds.includes(transactionId)));

const placeInbox = (
    state: CategorizeInboxStateInterface,
    rows: CategorizeInboxRowInterface[],
    clusters: CategorizeInboxClusterInterface[],
    defaultInstrumentId: number
): Pick<CategorizeInboxStateInterface, 'hidden' | 'excluded'> & { readonly placed: CategorizeInboxPlacedInterface } => {
    const isSameRows = state.rows === rows;
    const hidden = isSameRows ? state.hidden : keepPresentTransactionIds(state.hidden, rows);
    const excluded = isSameRows ? state.excluded : keepPresentTransactionIds(state.excluded, rows);
    const { placed, session } = state;

    if (
        isDefined(placed) &&
        placed.clusters === clusters &&
        placed.hidden === hidden &&
        placed.defaultInstrumentId === defaultInstrumentId
    ) {
        return { hidden, excluded, placed };
    }

    const view = categorizeInboxEngineService.placeClusters(clusters, session, hidden, defaultInstrumentId);

    return { hidden, excluded, placed: { clusters, hidden, defaultInstrumentId, view } };
};

const reducer = (state: CategorizeInboxStateInterface, action: CategorizeInboxActionInterface): CategorizeInboxStateInterface => {
    if (action.type === CategorizeInboxActionTypeEnum.EXCLUSION_TOGGLED) {
        const excluded = new Set(state.excluded);

        if (!excluded.delete(action.transactionId)) {
            excluded.add(action.transactionId);
        }

        return { ...state, excluded: keepPresentTransactionIds(excluded, state.rows) };
    }
    if (action.type === CategorizeInboxActionTypeEnum.EXCLUSION_SET) {
        const excluded = setExclusion(state.excluded, action.transactionIds, action.isExcluded);

        return { ...state, excluded: keepPresentTransactionIds(excluded, state.rows) };
    }
    if (action.type === CategorizeInboxActionTypeEnum.TRANSACTIONS_HIDDEN) {
        return { ...state, hidden: keepPresentTransactionIds(new Set([...state.hidden, ...action.transactionIds]), state.rows) };
    }
    if (action.type === CategorizeInboxActionTypeEnum.TRANSACTIONS_SHOWN) {
        return { ...state, hidden: new Set([...state.hidden].filter(transactionId => !action.transactionIds.includes(transactionId))) };
    }
    if (action.type === CategorizeInboxActionTypeEnum.ROWS_CHANGED) {
        return { ...state, rows: action.rows, hidden: action.hidden, excluded: action.excluded, placed: action.placed };
    }

    return { ...state, session: action.session, placed: action.placed };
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
    const cashWithdrawalResult = useLiveAtomValue(atmCashWithdrawalTransactionIdsAtom([transactionIds, titleMatchedTransactionIds]));
    const [state, dispatch] = useReducer(reducer, {
        session: { placements: new Map(), clustersByKey: new Map(), peakRowCount: 0 },
        placed: null,
        rows,
        hidden: new Set<number>(),
        excluded: new Set<number>()
    });
    const { hidden, excluded, placed } = placeInbox(state, rows, clusters, defaultInstrumentId);
    const { items, remainingCount, placements, clustersByKey } = placed.view;
    const peakRowCount = Math.max(state.session.peakRowCount, transactionIds.length);

    if (state.rows !== rows) {
        dispatch({ type: CategorizeInboxActionTypeEnum.ROWS_CHANGED, rows, hidden, excluded, placed });
    }

    if (
        !isLoading &&
        (placements !== state.session.placements ||
            clustersByKey !== state.session.clustersByKey ||
            peakRowCount !== state.session.peakRowCount)
    ) {
        dispatch({
            type: CategorizeInboxActionTypeEnum.SESSION_SYNCED,
            session: { placements, clustersByKey, peakRowCount },
            placed
        });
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
