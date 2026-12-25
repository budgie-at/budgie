import { customType } from 'drizzle-orm/sqlite-core';

import { packSystemFields } from './pack-system-fields.util';
import { unpackSystemFields } from './unpack-system-fields.util';

export const systemFieldsColumn = customType<{ data: string; driverData: string }>({
    dataType: () => 'text',
    toDriver: packSystemFields,
    fromDriver: unpackSystemFields
});
