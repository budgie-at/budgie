/* eslint-disable max-lines-per-function -- SEO page keeps unique content inline instead of registry-driven */
import { Trans } from '@lingui/react/macro';
import Link from 'next/link';

import { FeaturePageFaqItem } from '../../../feature/component/feature-page-faq-item/feature-page-faq-item';
import { FeaturePageFaqSection } from '../../../feature/component/feature-page-faq-section/feature-page-faq-section';
import { PillarHubBreadcrumbs } from '../../../feature/component/pillar-hub-breadcrumbs/pillar-hub-breadcrumbs';
import { PillarHubFeatureGrid } from '../../../feature/component/pillar-hub-feature-grid/pillar-hub-feature-grid';
import { PillarHubHeroBulletItem } from '../../../feature/component/pillar-hub-hero-bullet-item/pillar-hub-hero-bullet-item';
import { PillarHubHeroBulletList } from '../../../feature/component/pillar-hub-hero-bullet-list/pillar-hub-hero-bullet-list';
import { PillarHubHero } from '../../../feature/component/pillar-hub-hero/pillar-hub-hero';
import { PillarHubPageShell } from '../../../feature/component/pillar-hub-page-shell/pillar-hub-page-shell';
import { PillarHubSection } from '../../../feature/component/pillar-hub-section/pillar-hub-section';
import { createPillarHubGenerateMetadata } from '../../../feature/utils/create-pillar-hub-generate-metadata.util';
import { PageLangParam, initLingui } from '../../../i18n/init-lingui';

import { BANK_SYNC_PILLAR_HUB_METADATA } from './metadata';

export const generateMetadata = createPillarHubGenerateMetadata(BANK_SYNC_PILLAR_HUB_METADATA);

export default async function BankSyncPillarHubPage(props: PageLangParam) {
    const { lang } = await props.params;
    const i18n = initLingui(lang);

    return (
        <PillarHubPageShell lang={lang} meta={BANK_SYNC_PILLAR_HUB_METADATA}>
            <PillarHubHero
                breadcrumbs={<PillarHubBreadcrumbs current={i18n._(BANK_SYNC_PILLAR_HUB_METADATA.title)} locale={lang} />}
                heading={<Trans>Bank Sync & Statement Import — Bring Your Bank Data In</Trans>}
                locale={lang}
                tagline={
                    <Trans>
                        Connect a supported bank for automatic sync, or bring in statements from PDF, XLSX, or CSV. Budgie catches duplicate
                        imports, pairs up transfers on its own, and lets you fix a bad sync without starting over.
                    </Trans>
                }
                updatedAt={BANK_SYNC_PILLAR_HUB_METADATA.updatedAt}
            >
                <PillarHubHeroBulletList>
                    <PillarHubHeroBulletItem>
                        <Trans>Connect Monobank once and new transactions, jars, and FX rates arrive on their own</Trans>
                    </PillarHubHeroBulletItem>
                    <PillarHubHeroBulletItem>
                        <Trans>Connect EU banks such as N26 and Trade Republic through your own Enable Banking app</Trans>
                    </PillarHubHeroBulletItem>
                    <PillarHubHeroBulletItem>
                        <Trans>No live connection? Import statements from Erste PDF, PrivatBank XLSX, or any bank&apos;s CSV</Trans>
                    </PillarHubHeroBulletItem>
                    <PillarHubHeroBulletItem>
                        <Trans>Sync repairs find duplicate imports and pair your own-card transfers automatically</Trans>
                    </PillarHubHeroBulletItem>
                    <PillarHubHeroBulletItem>
                        <Trans>A re-sync window backfills recent history without touching your manual edits</Trans>
                    </PillarHubHeroBulletItem>
                    <PillarHubHeroBulletItem>
                        <Trans>Read-only Binance sync brings crypto balances into the same view — no trading, no withdrawals</Trans>
                    </PillarHubHeroBulletItem>
                </PillarHubHeroBulletList>
            </PillarHubHero>

            <PillarHubSection>
                <PillarHubFeatureGrid>
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/monobank-sync`}
                        index={0}
                        tagline={<Trans>Direct API. No aggregator. Full transaction history to your device.</Trans>}
                        title={<Trans>Monobank Expense Tracker — Direct API Sync, No Aggregator</Trans>}
                    />
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/eu-bank-sync`}
                        index={1}
                        tagline={
                            <Trans>N26, Trade Republic and other EU banks sync to your phone through your own Enable Banking app.</Trans>
                        }
                        title={<Trans>EU Bank Sync — Bank Data Straight to Your Phone</Trans>}
                    />
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/bank-integration-management`}
                        index={2}
                        tagline={<Trans>Cards, jars, and deposits share a single connection, so a token change is a one-time job.</Trans>}
                        title={<Trans>Bank Connections — One Credential, Many Accounts</Trans>}
                    />
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/bank-resync-window`}
                        index={3}
                        tagline={<Trans>Re-pull a slice. Keep your edits. No nuke-from-orbit.</Trans>}
                        title={<Trans>Windowed Bank Re-sync</Trans>}
                    />
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/sync-data-repairs`}
                        index={4}
                        tagline={
                            <Trans>Finds duplicate imports and pairs your own-card transfers that arrived as two separate rows.</Trans>
                        }
                        title={<Trans>Sync Data Repairs</Trans>}
                    />
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/transfer-pair-detection`}
                        index={5}
                        tagline={
                            <Trans>
                                Budgie consolidates obvious transfers and merchant refunds automatically, then leaves ambiguous matches for
                                review.
                            </Trans>
                        }
                        title={<Trans>Smart Transfer and Refund Consolidation</Trans>}
                    />
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/csv-import`}
                        index={6}
                        tagline={<Trans>Any bank, any column order — map it on one screen or start from a built-in preset.</Trans>}
                        title={<Trans>CSV Bank Statement Import</Trans>}
                    />
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/erste-bank-pdf-import`}
                        index={7}
                        tagline={<Trans>Classic and modern PDF formats — full statement import in seconds.</Trans>}
                        title={<Trans>Erste Bank PDF Import</Trans>}
                    />
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/privatbank-import`}
                        index={8}
                        tagline={<Trans>One-time import, MCC-mapped — long-press an account card to jump to the picker.</Trans>}
                        title={<Trans>PrivatBank XLSX Import</Trans>}
                    />
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/binance-sync`}
                        index={9}
                        tagline={
                            <Trans>
                                Spot, Funding, and Simple Earn balances plus P2P, trades, and rewards — signed with a read-only API key.
                            </Trans>
                        }
                        title={<Trans>Binance Sync — Read-Only Keys, Real Balances</Trans>}
                    />
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/installment-tracking`}
                        index={10}
                        tagline={<Trans>Turn a purchase paid in parts into a plan. Each synced monthly part attaches itself.</Trans>}
                        title={<Trans>Pay in Parts: Installment Tracking</Trans>}
                    />
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/inzhur-fund-tracking`}
                        index={11}
                        tagline={<Trans>Import your Inzhur operations and see each fund&apos;s value and return on what you paid.</Trans>}
                        title={<Trans>Inzhur Fund Certificates</Trans>}
                    />
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/stock-etf-tracking`}
                        index={12}
                        tagline={
                            <Trans>Add a manual brokerage, search a ticker or ISIN and see each position&apos;s value and return.</Trans>
                        }
                        title={<Trans>Stocks and ETFs</Trans>}
                    />
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/refund-matching`}
                        index={13}
                        tagline={
                            <Trans>A refund can find the purchase it belongs to, so spending and budgets count matched refunds net.</Trans>
                        }
                        title={<Trans>Automatic Refund Matching</Trans>}
                    />
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/stock-split-adjustment`}
                        index={14}
                        tagline={<Trans>When a stock or ETF splits, your share count, average cost and return are fixed for you.</Trans>}
                        title={<Trans>Automatic Stock Splits</Trans>}
                    />
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/holding-price-history`}
                        index={15}
                        tagline={
                            <Trans>Open a holding to see its price over a week, a month, 3 months or a year, next to your position.</Trans>
                        }
                        title={<Trans>Price History</Trans>}
                    />
                </PillarHubFeatureGrid>
            </PillarHubSection>

            <FeaturePageFaqSection locale={lang}>
                <FeaturePageFaqItem
                    answer={
                        <>
                            <Trans>
                                You need a personal token from Monobank, which you generate yourself and which only lets Budgie read your
                                data. Budgie imports your accounts and transactions, and refreshes them when you open the app and in the
                                background at the pace your phone allows, with no fixed interval. When you connect, you choose how far back
                                to load: 1, 3 or 6 months, a year, the whole period, or only new transactions.
                            </Trans>{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/monobank-sync`}>
                                <Trans>More about Monobank sync</Trans>
                            </Link>
                        </>
                    }
                    question={<Trans>What do I need to connect Monobank?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <>
                            <Trans>
                                Export a statement from Privat24 as an Excel file and pick it in Budgie. Each export is a one-time import
                                with no connection to your bank. If you import a newer export later, anything already in Budgie is skipped,
                                so nothing is duplicated.
                            </Trans>{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/privatbank-import`}>
                                <Trans>More about PrivatBank import</Trans>
                            </Link>
                        </>
                    }
                    question={<Trans>How do I import PrivatBank transactions?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <>
                            <Trans>
                                Yes. Download the PDF account statement from George, Erste&apos;s online banking, and pick it in Budgie.
                                Euro accounts are supported, and a later statement skips transactions you have already imported.
                            </Trans>{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/erste-bank-pdf-import`}>
                                <Trans>More about Erste PDF import</Trans>
                            </Link>
                        </>
                    }
                    question={<Trans>Can I import an Erste Bank Austria statement?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <>
                            <Trans>
                                Create a read-only API key in Binance with only reading enabled, never trading or withdrawals, and enter it
                                in Budgie. Your balances and history come in, and P2P purchases are matched with the bank payments you made
                                for them.
                            </Trans>{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/binance-sync`}>
                                <Trans>More about Binance sync</Trans>
                            </Link>
                        </>
                    }
                    question={<Trans>How does Binance sync work?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <>
                            <Trans>
                                Live sync works with Monobank, Binance and EU banks through your own Enable Banking app, and statement
                                import with PrivatBank and Erste Bank Austria. Any other bank can still be added: export a CSV file from its
                                app or website and map the columns once, or start from a built-in preset.
                            </Trans>{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/csv-import`}>
                                <Trans>More about CSV import</Trans>
                            </Link>
                        </>
                    }
                    question={<Trans>What if my bank is not on the list?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            Monobank and Binance connect with a personal API key for live, automatic sync, and EU banks such as N26 and
                            Trade Republic sync through your own Enable Banking app. Erste and PrivatBank statements import directly from
                            PDF or XLSX, and any other bank works through flexible CSV import with column mapping or a built-in preset.
                        </Trans>
                    }
                    question={<Trans>Which banks does Budgie support?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            No. For Monobank, you use a personal API token. For EU banks, you approve access at your bank. The sign-in
                            result returns via budgie.at, while Enable Banking sends transactions to your phone. File imports need no bank
                            login.
                        </Trans>
                    }
                    question={<Trans>Do I need to give Budgie my bank login?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            Nothing is lost. Each connection commits what it fetched to your local database as it completes, and every row
                            carries a source id, so the next sync picks up where it left off without creating duplicates.
                        </Trans>
                    }
                    question={<Trans>What happens if a sync fails partway through?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            Yes. Each account picks the method that fits its bank — live sync, a one-time statement import, or manual entry
                            — and they all sit side by side in the same budget. Sync data repairs and transfer detection run across every
                            account regardless of how its transactions arrived.
                        </Trans>
                    }
                    question={<Trans>Can I use bank sync and CSV import together?</Trans>}
                />
            </FeaturePageFaqSection>
        </PillarHubPageShell>
    );
}
