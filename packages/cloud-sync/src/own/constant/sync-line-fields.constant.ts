import { SYNC_LINE_KEYS } from './sync-line-keys.constant';

export const SYNC_LINE_FIELDS: readonly string[] = ['entries', 'tags', 'actions', ...Object.keys(SYNC_LINE_KEYS)];
