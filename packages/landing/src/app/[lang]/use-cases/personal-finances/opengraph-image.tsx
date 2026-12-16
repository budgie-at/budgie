/* oxlint-disable lingui/no-unlocalized-strings */
import { createUseCaseOgRoute } from '../../../../use-case/utils/create-use-case-og-route.util';

import { PERSONAL_FINANCES_USE_CASE_METADATA } from './metadata';

export const alt = 'Personal Budget App for Everyday Spending — Budgie';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default createUseCaseOgRoute('bulk-categorize-transactions', PERSONAL_FINANCES_USE_CASE_METADATA);
