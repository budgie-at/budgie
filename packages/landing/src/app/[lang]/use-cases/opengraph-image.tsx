/* oxlint-disable lingui/no-unlocalized-strings */
import { msg } from '@lingui/core/macro';

import { createUseCaseOgRoute } from '../../../use-case/utils/create-use-case-og-route.util';

import { USE_CASES_HUB_METADATA } from './metadata';

export const alt = 'Practical Budgeting and Expense Tracking Guides — Budgie';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default createUseCaseOgRoute('bulk-categorize-transactions', {
    metaTitle: USE_CASES_HUB_METADATA.metaTitle,
    tagline: msg`What would you like to track in Budgie?`
});
