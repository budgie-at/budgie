/* oxlint-disable lingui/no-unlocalized-strings */
import { createUseCaseOgRoute } from '../../../../use-case/utils/create-use-case-og-route.util';

import { SUBSCRIPTIONS_USE_CASE_METADATA } from './metadata';

export const alt = 'Subscription Tracker and Renewal Calendar — Budgie';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default createUseCaseOgRoute('offline-first-expense-tracker', SUBSCRIPTIONS_USE_CASE_METADATA);
