import {
    CategorizeInboxLabelKindEnum,
    TransactionCategorizeInboxRepository,
    categorizeInboxEngineService,
    categorizeInboxReuseService
} from '@budgie/categorization';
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
import * as Option from 'effect/Option';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';

import { isDefined } from '@rnw-community/shared';

import { databaseQueryAtom } from '../../@generic/utils/database-query-atom.util';
import { databaseQueryFamily } from '../../@generic/utils/database-query-family.util';
import { sortUniqueNumbers } from '../../@generic/utils/sort-unique-numbers.util';
import { defaultInstrumentIdAtom } from '../../settings/constants/settings-atoms.constant';
import { TRANSACTION_LIST_TABLES } from '../../transaction/constant/transaction-list-tables.constant';
import { denormalizeTransactionFilterKey } from '../../transaction/utils/denormalize-transaction-filter-key.util';
import { normalizeTransactionFilterKey } from '../../transaction/utils/normalize-transaction-filter-key.util';

import type { NormalizedTransactionFilterKeyInterface } from '../../transaction/interface/normalized-transaction-filter-key.interface';
import type { CategorizeInboxClustersDataInterface } from '../interface/categorize-inbox-clusters-data.interface';
import type { CategorizeInboxBuildContextInterface, CategorizeInboxRowInterface, LabelEvidenceRowInterface } from '@budgie/categorization';
import type { LanguageEnum, TransactionFilterInterface } from '@budgie/contracts';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';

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

const getPreviousValue = <A>(previous: Option.Option<AsyncResult.AsyncResult<A, unknown>>): A | null =>
    previous.pipe(Option.flatMap(AsyncResult.value), Option.getOrNull);

const inboxRowsFamily = Atom.family(
    ([labelKind, filtersKey]: readonly [CategorizeInboxLabelKindEnum, NormalizedTransactionFilterKeyInterface]) =>
        databaseQueryAtom(INBOX_ROWS_TABLES, get => {
            const previous = getPreviousValue(get.self<AsyncResult.AsyncResult<CategorizeInboxRowInterface[], unknown>>()) ?? [];
            const filters = denormalizeTransactionFilterKey(filtersKey);

            return Effect.flatMap(TransactionCategorizeInboxRepository, repository =>
                labelKind === CategorizeInboxLabelKindEnum.CATEGORY
                    ? repository.findUncategorizedRows(filters)
                    : repository.findUntaggedRows(filters)
            ).pipe(Effect.map(rows => categorizeInboxReuseService.reuseRows(previous, rows)));
        })
);

export const uncategorizedRowsAtom = (filters: TransactionFilterInterface) =>
    inboxRowsFamily([CategorizeInboxLabelKindEnum.CATEGORY, normalizeTransactionFilterKey(filters)]);

export const untaggedRowsAtom = (filters: TransactionFilterInterface) =>
    inboxRowsFamily([CategorizeInboxLabelKindEnum.TAG, normalizeTransactionFilterKey(filters)]);

const makeEvidenceAtom = (labelKind: CategorizeInboxLabelKindEnum, labelTable: SQLiteTable) =>
    databaseQueryAtom([TransactionEntityTable, TransactionEntryEntityTable, labelTable], get => {
        const previous = getPreviousValue(get.self<AsyncResult.AsyncResult<LabelEvidenceRowInterface[], unknown>>()) ?? [];

        return Effect.flatMap(TransactionCategorizeInboxRepository, repository =>
            labelKind === CategorizeInboxLabelKindEnum.CATEGORY ? repository.findCategoryEvidence : repository.findTagEvidence
        ).pipe(Effect.map(evidence => categorizeInboxReuseService.reuseEvidence(previous, evidence)));
    });

export const categoryEvidenceAtom = makeEvidenceAtom(CategorizeInboxLabelKindEnum.CATEGORY, CategoryEntityTable);

export const tagEvidenceAtom = makeEvidenceAtom(CategorizeInboxLabelKindEnum.TAG, TransactionTagsEntityTable);

const categorizeInboxContextAtom = Atom.family((labelKind: CategorizeInboxLabelKindEnum) =>
    Atom.make(get => {
        const evidenceAtom = labelKind === CategorizeInboxLabelKindEnum.CATEGORY ? categoryEvidenceAtom : tagEvidenceAtom;
        const defaultInstrumentId = get(defaultInstrumentIdAtom);
        const previous = getPreviousValue(get.self<AsyncResult.AsyncResult<CategorizeInboxBuildContextInterface, unknown>>());

        return AsyncResult.map(get(evidenceAtom), evidence =>
            previous?.evidence === evidence && previous.defaultInstrumentId === defaultInstrumentId
                ? previous
                : categorizeInboxEngineService.buildContext(evidence, defaultInstrumentId, labelKind)
        );
    })
);

const categorizeInboxClustersFamily = Atom.family(
    ([labelKind, filtersKey, todayMs]: readonly [CategorizeInboxLabelKindEnum, NormalizedTransactionFilterKeyInterface, number]) =>
        Atom.make(get => {
            const rowsResult = get(inboxRowsFamily([labelKind, filtersKey]));
            const contextResult = get(categorizeInboxContextAtom(labelKind));
            const previous = getPreviousValue(get.self<AsyncResult.AsyncResult<CategorizeInboxClustersDataInterface, unknown>>());
            const now = new Date(todayMs);

            return AsyncResult.map(AsyncResult.all([rowsResult, contextResult]), ([rows, context]) =>
                isDefined(previous) && previous.rows === rows && previous.context === context
                    ? previous
                    : {
                          rows,
                          context,
                          transactionIds: sortUniqueNumbers(rows.map(row => row.transactionId)),
                          titleMatchedTransactionIds: sortUniqueNumbers(
                              rows.filter(row => isLikelyAtmCashWithdrawalTitle(row.title)).map(row => row.transactionId)
                          ),
                          clusters: categorizeInboxEngineService.buildClusters(
                              rows,
                              context,
                              now,
                              isDefined(previous) ? { clusters: previous.clusters, context: previous.context, now } : null
                          )
                      }
            );
        }).pipe(Atom.setIdleTTL(30_000))
);

export const categorizeInboxClustersAtom = (
    labelKind: CategorizeInboxLabelKindEnum,
    filters: TransactionFilterInterface,
    todayMs: number
) => categorizeInboxClustersFamily([labelKind, normalizeTransactionFilterKey(filters), todayMs]);

export const atmCashWithdrawalTransactionIdsAtom = Atom.family(
    ([transactionIds, titleMatchedTransactionIds]: readonly [readonly number[], readonly number[]]) =>
        databaseQueryAtom(
            [
                TransactionEntityTable,
                TransactionEntryEntityTable,
                AccountEntityTable,
                InstrumentEntityTable,
                MccCategoryEntityTable,
                TransactionRejectedGroupEntityTable
            ],
            Effect.flatMap(ConsolidationCoordinatorService, consolidationCoordinatorService =>
                consolidationCoordinatorService.findAtmCashWithdrawalTransactionIds(transactionIds, titleMatchedTransactionIds)
            )
        ).pipe(Atom.setIdleTTL(0))
);

const filedTransactionsFamily = databaseQueryFamily(
    TRANSACTION_LIST_TABLES,
    TransactionViewRepository,
    (transactionViewRepository, [transactionIds, language]: readonly [readonly number[], LanguageEnum]) =>
        transactionViewRepository.getByIds(transactionIds, language).pipe(Effect.map(transactions => ({ transactionIds, transactions })))
);

export const filedTransactionsAtom = ([transactionIds, language]: readonly [readonly number[], LanguageEnum]) =>
    filedTransactionsFamily([sortUniqueNumbers(transactionIds), language]);
