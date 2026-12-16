/* oxlint-disable lingui/no-unlocalized-strings */
import { createUseCaseOgRoute } from '../../../../use-case/utils/create-use-case-og-route.util';

import { INVESTORS_USE_CASE_METADATA } from './metadata';

export const alt = 'Net Worth App for Investors: Stocks, Cash, Debt — Budgie';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default createUseCaseOgRoute('holding-price-history', INVESTORS_USE_CASE_METADATA);
