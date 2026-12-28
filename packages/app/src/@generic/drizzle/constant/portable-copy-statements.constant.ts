/* oxlint-disable lingui/no-unlocalized-strings */
export const PORTABLE_COPY_STATEMENTS = [
    "UPDATE migrated.sync_record SET system_fields = NULL, payload = CASE WHEN record_type IN ('Account', 'Budget') THEN payload END",
    'VACUUM migrated'
] as const;
