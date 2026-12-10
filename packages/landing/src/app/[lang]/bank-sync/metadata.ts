import { msg } from '@lingui/core/macro';

import { PillarEnum } from '../../../feature/constant/pillar.enum';

import type { PillarHubMetadataInterface } from '../../../feature/interface/pillar-hub-metadata.interface';

export const BANK_SYNC_PILLAR_HUB_METADATA: PillarHubMetadataInterface = {
    slug: 'bank-sync',
    pillar: PillarEnum.BANK,
    title: msg`Bank Sync & Statement Import — Bring Your Bank Data In`,
    metaTitle: msg`Bank Sync & Statement Import — Budgie`,
    metaDescription: msg`Sync Monobank, Binance, or EU banks via Enable Banking, or import Erste PDF, Privat24 Excel, and CSV statements with automatic deduplication.`,
    seoKeywords: [
        msg`bank sync budget app`,
        msg`bank statement import app`,
        msg`automatic bank sync`,
        msg`CSV bank import`,
        msg`duplicate transaction cleanup`
    ],
    relatedArticleSlugs: [
        'monobank-api-token',
        'monobank-expense-tracking',
        'erste-george-pdf-statement-import',
        'privat24-statement-excel-import',
        'uah-eur-budget-ukrainians-in-eu'
    ],
    publishedAt: '2026-09-26',
    updatedAt: '2026-12-10'
};
