/* oxlint-disable lingui/no-unlocalized-strings */
import { createUseCaseOgRoute } from '../../../../use-case/utils/create-use-case-og-route.util';

import { FAMILIES_USE_CASE_METADATA } from './metadata';

export const alt = 'Family Budget App for Groceries and Bills — Budgie';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default createUseCaseOgRoute('budget-planning', FAMILIES_USE_CASE_METADATA);
