import {
    AccountEntityTable,
    BankIntegrationEntityTable,
    InstrumentDailyMarketPriceEntityTable,
    InstrumentEntityTable,
    SyncEntityTable,
    TransactionEntityTable,
    TransactionEntryEntityTable
} from '@budgie/contracts';
import { toKyivDay } from '@budgie/sync';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { createLazyServiceLoader } from '../../@generic/utils/create-lazy-service-loader.util';
import { databaseQueryAtom } from '../../@generic/utils/database-query-atom.util';

const GAIN_TABLES = [
    AccountEntityTable,
    BankIntegrationEntityTable,
    SyncEntityTable,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    InstrumentDailyMarketPriceEntityTable,
    InstrumentEntityTable
];

const withInzhurGainService = createLazyServiceLoader(
    () => import('@budgie/sync'),
    ({ InzhurGainService }) => ({ service: InzhurGainService, layer: InzhurGainService.layer })
);

const institutionReportAtom = Atom.family((today: string) =>
    databaseQueryAtom(
        GAIN_TABLES,
        withInzhurGainService(inzhurGainService => inzhurGainService.getInstitutionReport(today))
    )
);

const fundReportAtom = Atom.family((key: string) => {
    const [accountId, today] = key.split('|');

    return databaseQueryAtom(
        GAIN_TABLES,
        withInzhurGainService(inzhurGainService => inzhurGainService.getFundReport(Number(accountId), today))
    );
});

const fundCostReturnAtom = Atom.family((key: string) => {
    const [accountId, today] = key.split('|');

    return databaseQueryAtom(
        GAIN_TABLES,
        withInzhurGainService(inzhurGainService => inzhurGainService.getFundCostReturn(Number(accountId), today))
    );
});

const getToday = () => toKyivDay(new Date());

export const useInzhurInstitutionGainQuery = () => AsyncResult.getOrElse(useLiveAtomValue(institutionReportAtom(getToday())), () => null);

export const useInzhurFundGainQuery = (fundAccountId: number) =>
    AsyncResult.getOrElse(useLiveAtomValue(fundReportAtom(`${fundAccountId}|${getToday()}`)), () => null);

export const useInzhurFundCostReturnQuery = (fundAccountId: number) =>
    AsyncResult.getOrElse(useLiveAtomValue(fundCostReturnAtom(`${fundAccountId}|${getToday()}`)), () => null);
