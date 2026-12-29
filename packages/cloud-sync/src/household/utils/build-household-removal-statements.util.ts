import { HOUSEHOLD_SYNC_ZONE } from '@budgie/contracts';

import { buildZoneRemovalStatements } from './build-zone-removal-statements.util';

export const buildHouseholdRemovalStatements = (databasePrefix: string): readonly string[] =>
    buildZoneRemovalStatements(databasePrefix, `= '${HOUSEHOLD_SYNC_ZONE}'`);
