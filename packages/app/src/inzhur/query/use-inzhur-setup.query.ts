import { AccountEntityTable, BankIntegrationEntityTable, SyncEntityTable } from '@budgie/contracts';
import * as AsyncResult from 'effect/reactivity/AsyncResult';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { databaseQueryAtom } from '../../@generic/utils/database-query-atom.util';
import { withInzhurSetupService } from '../utils/with-inzhur-setup-service.util';

const inzhurSetupAtom = databaseQueryAtom(
    [AccountEntityTable, BankIntegrationEntityTable, SyncEntityTable],
    withInzhurSetupService(inzhurSetupService => inzhurSetupService.findSetup())
);

export const useInzhurSetupQuery = () => {
    const result = useLiveAtomValue(inzhurSetupAtom);

    return { setup: AsyncResult.getOrElse(result, () => null), isLoading: AsyncResult.isInitial(result) };
};
