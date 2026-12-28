/* oxlint-disable lingui/no-unlocalized-strings */
export const PORTABLE_COPY_STATEMENTS = [
    'UPDATE migrated.sync_record SET system_fields = NULL, payload = NULL, updated_at = 0',
    'VACUUM migrated'
] as const;
