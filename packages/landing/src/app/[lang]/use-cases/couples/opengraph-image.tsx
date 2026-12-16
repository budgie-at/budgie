/* oxlint-disable lingui/no-unlocalized-strings */
import { createUseCaseOgRoute } from '../../../../use-case/utils/create-use-case-og-route.util';

import { COUPLES_USE_CASE_METADATA } from './metadata';

export const alt = 'Budget App for Couples: Share Some Accounts — Budgie';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default createUseCaseOgRoute('account-management', COUPLES_USE_CASE_METADATA);
