import { CategorizeInboxLabelKindEnum, TransactionCategorizeInboxRepository, categorizeInboxEngineService } from '@budgie/categorization';
import { ConsolidationCoordinatorService, isLikelyAtmCashWithdrawalTitle } from '@budgie/consolidation';
import {
    AccountEntityTable,
    CategoryEntityTable,
    DebtEventEntityTable,
    InstrumentEntityTable,
    MccCategoryEntityTable,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionRejectedGroupEntityTable,
    TransactionTagsEntityTable,
    TransactionViewRepository
} from '@budgie/contracts';
import * as Effect from 'effect/Effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';

import { databaseQueryAtom } from '../../@generic/utils/database-query-atom.util';
import { databaseQueryFamily } from '../../@generic/utils/database-query-family.util';
import { sortUniqueNumbers } from '../../@generic/utils/sort-unique-numbers.util';
import { defaultInstrumentIdAtom } from '../../settings/constants/settings-atoms.constant';
import { TRANSACTION_LIST_TABLES } from '../../transaction/constant/transaction-list-tables.constant';
import { denormalizeTransactionFilterKey } from '../../transaction/utils/denormalize-transaction-filter-key.util';
import { normalizeTransactionFilterKey } from '../../transaction/utils/normalize-transaction-filter-key.util';

import type { NormalizedTransactionFilterKeyInterface } from '../../transaction/interface/normalized-transaction-filter-key.interface';
import type { LanguageEnum, TransactionFilterInterface } from '@budgie/contracts';

const INBOX_ROWS_TABLES = [
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionTagsEntityTable,
    AccountEntityTable,
    InstrumentEntityTable,
    MccCategoryEntityTable,
    CategoryEntityTable,
    DebtEventEntityTable
];

const uncategorizedRowsFamily = databaseQueryFamily(
    INBOX_ROWS_TABLES,
    TransactionCategorizeInboxRepository,
    (repository, filtersKey: NormalizedTransactionFilterKeyInterface) =>
        repository.findUncategorizedRows(denormalizeTransactionFilterKey(filtersKey))
);

const untaggedRowsFamily = databaseQueryFamily(
    INBOX_ROWS_TABLES,
    TransactionCategorizeInboxRepository,
    (repository, filtersKey: NormalizedTransactionFilterKeyInterface) =>
        repository.findUntaggedRows(denormalizeTransactionFilterKey(filtersKey))
);

export const uncategorizedRowsAtom = (filters: TransactionFilterInterface) =>
    uncategorizedRowsFamily(normalizeTransactionFilterKey(filters));

export const untaggedRowsAtom = (filters: TransactionFilterInterface) => untaggedRowsFamily(normalizeTransactionFilterKey(filters));

export const categoryEvidenceAtom = databaseQueryAtom(
    [TransactionEntityTable, TransactionEntryEntityTable, CategoryEntityTable],
    Effect.flatMap(TransactionCategorizeInboxRepository, repository => repository.findCategoryEvidence)
);

export const tagEvidenceAtom = databaseQueryAtom(
    [TransactionEntityTable, TransactionEntryEntityTable, TransactionTagsEntityTable],
    Effect.flatMap(TransactionCategorizeInboxRepository, repository => repository.findTagEvidence)
);

const categorizeInboxContextAtom = Atom.family((labelKind: CategorizeInboxLabelKindEnum) =>
    Atom.make(get => {
        const evidenceAtom = labelKind === CategorizeInboxLabelKindEnum.CATEGORY ? categoryEvidenceAtom : tagEvidenceAtom;
        const defaultInstrumentId = get(defaultInstrumentIdAtom);

        return AsyncResult.map(get(evidenceAtom), evidence =>
            categorizeInboxEngineService.buildContext(evidence, defaultInstrumentId, labelKind)
        );
    })
);

const categorizeInboxClustersFamily = Atom.family(
    ([labelKind, filtersKey, todayMs]: readonly [CategorizeInboxLabelKindEnum, NormalizedTransactionFilterKeyInterface, number]) =>
        Atom.make(get => {
            const rowsFamily = labelKind === CategorizeInboxLabelKindEnum.CATEGORY ? uncategorizedRowsFamily : untaggedRowsFamily;
            const rowsResult = get(rowsFamily(filtersKey));
            const contextResult = get(categorizeInboxContextAtom(labelKind));

            return AsyncResult.map(AsyncResult.all([rowsResult, contextResult]), ([rows, context]) => ({
                rows,
                transactionIds: sortUniqueNumbers(rows.map(row => row.transactionId)),
                titleMatchedTransactionIds: sortUniqueNumbers(
                    rows.filter(row => isLikelyAtmCashWithdrawalTitle(row.title)).map(row => row.transactionId)
                ),
                clusters: categorizeInboxEngineService.buildClusters(rows, context, new Date(todayMs))
            }));
        }).pipe(Atom.setIdleTTL(30_000))
);

export const categorizeInboxClustersAtom = (
    labelKind: CategorizeInboxLabelKindEnum,
    filters: TransactionFilterInterface,
    todayMs: number
) => categorizeInboxClustersFamily([labelKind, normalizeTransactionFilterKey(filters), todayMs]);

const atmCashWithdrawalTransactionIdsFamily = databaseQueryFamily(
    [
        TransactionEntityTable,
        TransactionEntryEntityTable,
        AccountEntityTable,
        InstrumentEntityTable,
        MccCategoryEntityTable,
        TransactionRejectedGroupEntityTable
    ],
    ConsolidationCoordinatorService,
    (consolidationCoordinatorService, [transactionIds, titleMatchedTransactionIds]: readonly [readonly number[], readonly number[]]) =>
        consolidationCoordinatorService.findAtmCashWithdrawalTransactionIds(transactionIds, titleMatchedTransactionIds)
);

export const atmCashWithdrawalTransactionIdsAtom = (transactionIds: readonly number[], titleMatchedTransactionIds: readonly number[]) =>
    atmCashWithdrawalTransactionIdsFamily([transactionIds, titleMatchedTransactionIds]);

const filedTransactionsFamily = databaseQueryFamily(
    TRANSACTION_LIST_TABLES,
    TransactionViewRepository,
    (transactionViewRepository, [transactionIds, language]: readonly [readonly number[], LanguageEnum]) =>
        transactionViewRepository.getByIds(transactionIds, language).pipe(Effect.map(transactions => ({ transactionIds, transactions })))
);

export const filedTransactionsAtom = ([transactionIds, language]: readonly [readonly number[], LanguageEnum]) =>
    filedTransactionsFamily([sortUniqueNumbers(transactionIds), language]);
