import { deflateSync, strFromU8, strToU8 } from 'fflate';

import { ARCHIVED_SYSTEM_FIELDS_PREFIX } from '../constant/archived-system-fields-prefix.constant';
import { PACKED_SYSTEM_FIELDS_PREFIX } from '../constant/packed-system-fields-prefix.constant';
import { SYSTEM_FIELDS_DICTIONARY } from '../constant/system-fields-dictionary.constant';

export const packSystemFields = (systemFields: string): string =>
    systemFields.startsWith(ARCHIVED_SYSTEM_FIELDS_PREFIX)
        ? `${PACKED_SYSTEM_FIELDS_PREFIX}${btoa(strFromU8(deflateSync(strToU8(atob(systemFields), true), { dictionary: SYSTEM_FIELDS_DICTIONARY }), true))}`
        : systemFields;
