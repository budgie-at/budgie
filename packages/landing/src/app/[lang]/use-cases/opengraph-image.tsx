/* oxlint-disable lingui/no-unlocalized-strings */
import { createUseCaseOgRoute } from '../../../use-case/utils/create-use-case-og-route.util';

import { USE_CASES_HUB_METADATA } from './metadata';

export const alt = 'Budgie Use Cases: Real Money Routines, Step by Step';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default createUseCaseOgRoute('bulk-categorize-transactions', USE_CASES_HUB_METADATA);
