import { SUPPORTED_LOCALES } from './src/i18n/supported-locales.constant.mjs';

import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
    poweredByHeader: false,
    reactCompiler: true,
    cacheComponents: true,
    partialPrefetching: true,
    images: {
        formats: ['image/webp'],
        minimumCacheTTL: 2_678_400
    },
    experimental: {
        cpus: 4,
        inlineCss: true,
        memoryBasedWorkersCount: true,
        preloadEntriesOnStart: false,
        swcPlugins: [['@lingui/swc-plugin', {}]],
        useTypeScriptCli: false
    },
    async redirects() {
        return [
            ['ai-merchant-translation', '/features/ai-category-translation'],
            ['statistics-tags-tab', '/features/tag-analytics'],
            ['crypto-price-history', '/features/crypto-investment-tracking'],
            ['on-device-ai-budget-app', '/ai-features'],
            ['open-source-budget-app-mobile', '/open-source'],
            ['offline-first-expense-tracker', '/offline-first'],
            ['private-budget-app-alternative', '/privacy'],
            ['no-bank-login-budget-app', '/privacy'],
            ['convert-to-transfer', '/features/transaction-long-press-menu'],
            ['convert-to-refund', '/features/transaction-long-press-menu']
        ]
            .map(([retiredSlug, destination]) => ({
                source: `/:lang(${SUPPORTED_LOCALES.join('|')})/features/${retiredSlug}`,
                destination: `/:lang${destination}`,
                permanent: true
            }))
            .concat(
                [
                    ['whats-new-august-september-2026', '/changelog'],
                    ['whats-new-september-2026', '/changelog'],
                    ['mint-alternatives-developers', '/blog/mint-shutdown-private-alternative'],
                    ['offline-first-privacy-financial-app', '/blog/cloud-budgeting-privacy-risks'],
                    ['offline-first-bank-data-safety', '/blog/cloud-budgeting-privacy-risks'],
                    ['budgie-offline-financial-data', '/privacy']
                ].map(([retiredSlug, destination]) => ({
                    source: `/:lang(${SUPPORTED_LOCALES.join('|')})/blog/${retiredSlug}`,
                    destination: `/:lang${destination}`,
                    permanent: true
                }))
            )
            .concat([{ source: '/llms-full.txt', destination: '/llms.txt', permanent: true }]);
    },
    async headers() {
        return [
            {
                source: '/(.*)',
                headers: [
                    // oxlint-disable-next-line lingui/no-unlocalized-strings
                    { key: 'X-Content-Type-Options', value: 'nosniff' },
                    // oxlint-disable-next-line lingui/no-unlocalized-strings
                    { key: 'X-Frame-Options', value: 'DENY' },
                    // oxlint-disable-next-line lingui/no-unlocalized-strings
                    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
                    // oxlint-disable-next-line lingui/no-unlocalized-strings
                    { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
                    // oxlint-disable-next-line lingui/no-unlocalized-strings
                    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
                    // oxlint-disable-next-line lingui/no-unlocalized-strings
                    { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' }
                ]
            },
            {
                source: '/.well-known/apple-app-site-association',
                headers: [
                    // oxlint-disable-next-line lingui/no-unlocalized-strings
                    { key: 'Content-Type', value: 'application/json' }
                ]
            },
            {
                source: '/ota/manifest.plist',
                headers: [
                    // oxlint-disable-next-line lingui/no-unlocalized-strings
                    { key: 'Content-Type', value: 'text/xml' },
                    // oxlint-disable-next-line lingui/no-unlocalized-strings
                    { key: 'Cache-Control', value: 'no-store' }
                ]
            }
        ];
    }
};

export default nextConfig;
