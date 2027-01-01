import { File } from 'expo-file-system';

import { deleteIfExists } from '../../utils/delete-if-exists.util';

export const deleteDatabaseFiles = (uri: string): void => {
    for (const suffix of ['-wal', '-shm', '-journal', '']) {
        deleteIfExists(new File(`${uri}${suffix}`));
    }
};
