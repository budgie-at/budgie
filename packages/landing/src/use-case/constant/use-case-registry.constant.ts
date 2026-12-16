import { COUPLES_USE_CASE_METADATA } from '../../app/[lang]/use-cases/couples/metadata';
import { DEBTS_AND_LOANS_USE_CASE_METADATA } from '../../app/[lang]/use-cases/debts-and-loans/metadata';
import { EXPATS_USE_CASE_METADATA } from '../../app/[lang]/use-cases/expats/metadata';
import { FAMILIES_USE_CASE_METADATA } from '../../app/[lang]/use-cases/families/metadata';
import { FREELANCERS_USE_CASE_METADATA } from '../../app/[lang]/use-cases/freelancers/metadata';
import { INVESTORS_USE_CASE_METADATA } from '../../app/[lang]/use-cases/investors/metadata';
import { PERSONAL_FINANCES_USE_CASE_METADATA } from '../../app/[lang]/use-cases/personal-finances/metadata';
import { PRIVACY_FIRST_USE_CASE_METADATA } from '../../app/[lang]/use-cases/privacy-first/metadata';
import { SUBSCRIPTIONS_USE_CASE_METADATA } from '../../app/[lang]/use-cases/subscriptions/metadata';
import { TRAVELERS_USE_CASE_METADATA } from '../../app/[lang]/use-cases/travelers/metadata';

import type { UseCaseMetadataInterface } from '../interface/use-case-metadata.interface';

export const USE_CASE_REGISTRY: readonly UseCaseMetadataInterface[] = [
    PERSONAL_FINANCES_USE_CASE_METADATA,
    COUPLES_USE_CASE_METADATA,
    FAMILIES_USE_CASE_METADATA,
    FREELANCERS_USE_CASE_METADATA,
    EXPATS_USE_CASE_METADATA,
    INVESTORS_USE_CASE_METADATA,
    TRAVELERS_USE_CASE_METADATA,
    PRIVACY_FIRST_USE_CASE_METADATA,
    SUBSCRIPTIONS_USE_CASE_METADATA,
    DEBTS_AND_LOANS_USE_CASE_METADATA
];
