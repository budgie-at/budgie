import { msg } from '@lingui/core/macro';

import type { UnsupportedBackupError } from '../error/unsupported-backup.error';
import type { MessageDescriptor } from '@lingui/core';

export const getUnsupportedBackupMessage = ({ isFromNewerVersion }: UnsupportedBackupError): MessageDescriptor =>
    isFromNewerVersion
        ? msg`This backup was made by a newer Budgie version. Update the app and try again.`
        : msg`This backup was made by an older Budgie version and cannot be restored.`;
