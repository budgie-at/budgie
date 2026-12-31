import { HouseholdShareService } from '@budgie/cloud-sync';
import { AccountEntityTable, SettingsEntityTable, SyncRecordEntityTable, SyncZoneRegistryEntityTable } from '@budgie/contracts';
import * as Effect from 'effect/Effect';

import { databaseQueryAtom } from '../../@generic/utils/database-query-atom.util';

export const householdShareEverythingAtom = databaseQueryAtom(
    [AccountEntityTable, SettingsEntityTable, SyncRecordEntityTable, SyncZoneRegistryEntityTable],
    Effect.flatMap(HouseholdShareService, householdShareService => householdShareService.findShareEverythingState())
);
