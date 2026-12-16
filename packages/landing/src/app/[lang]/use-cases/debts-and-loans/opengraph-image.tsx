/* oxlint-disable lingui/no-unlocalized-strings */
import { createUseCaseOgRoute } from '../../../../use-case/utils/create-use-case-og-route.util';

import { DEBTS_AND_LOANS_USE_CASE_METADATA } from './metadata';

export const alt = 'Debt and IOU Tracker for Personal Loans — Budgie';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default createUseCaseOgRoute('debt-tracking', DEBTS_AND_LOANS_USE_CASE_METADATA);
