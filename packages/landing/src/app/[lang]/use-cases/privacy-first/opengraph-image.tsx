/* oxlint-disable lingui/no-unlocalized-strings */
import { createUseCaseOgRoute } from '../../../../use-case/utils/create-use-case-og-route.util';

import { PRIVACY_FIRST_USE_CASE_METADATA } from './metadata';

export const alt = 'Private Budget App With No Sign-Up — Budgie';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default createUseCaseOgRoute('pin-app-lock', PRIVACY_FIRST_USE_CASE_METADATA);
