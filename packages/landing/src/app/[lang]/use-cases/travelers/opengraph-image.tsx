/* oxlint-disable lingui/no-unlocalized-strings */
import { createUseCaseOgRoute } from '../../../../use-case/utils/create-use-case-og-route.util';

import { TRAVELERS_USE_CASE_METADATA } from './metadata';

export const alt = 'Travel Expense Tracker That Works Offline — Budgie';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default createUseCaseOgRoute('transaction-tags', TRAVELERS_USE_CASE_METADATA);
