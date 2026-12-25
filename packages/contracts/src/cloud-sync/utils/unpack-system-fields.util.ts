import { inflateSync, strFromU8, strToU8 } from 'fflate';

import { PACKED_SYSTEM_FIELDS_PREFIX } from '../constant/packed-system-fields-prefix.constant';
import { SYSTEM_FIELDS_DICTIONARY } from '../constant/system-fields-dictionary.constant';

export const unpackSystemFields = (stored: string): string =>
    stored.startsWith(PACKED_SYSTEM_FIELDS_PREFIX)
        ? btoa(
              strFromU8(
                  inflateSync(strToU8(atob(stored.slice(PACKED_SYSTEM_FIELDS_PREFIX.length)), true), {
                      dictionary: SYSTEM_FIELDS_DICTIONARY
                  }),
                  true
              )
          )
        : stored;
