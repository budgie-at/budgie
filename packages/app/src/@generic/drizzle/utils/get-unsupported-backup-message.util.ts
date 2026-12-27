import { msg } from '@lingui/core/macro';

import type { UnsupportedBackupError } from '../error/unsupported-backup.error';

export const getUnsupportedBackupMessage = ({ isFromNewerVersion }: Pick<UnsupportedBackupError, 'isFromNewerVersion'>) =>
    isFromNewerVersion
        ? msg`This backup was made by a newer Budgie version. Update Budgie, then try again.`
        : msg`This backup was made by an older Budgie version and cannot be restored.`;
