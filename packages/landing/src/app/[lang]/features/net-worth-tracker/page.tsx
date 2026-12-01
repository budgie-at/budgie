/* eslint-disable max-lines-per-function */
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import Link from 'next/link';
import { Coins, Scale, ToggleOn } from 'reicon-react';

import { FeatureBenefits } from '../../../../feature/component/feature-benefits/feature-benefits';
import { FeatureBreadcrumbs } from '../../../../feature/component/feature-breadcrumbs/feature-breadcrumbs';
import { FeatureDetails } from '../../../../feature/component/feature-details/feature-details';
import { FeatureFaq } from '../../../../feature/component/feature-faq/feature-faq';
import { FeaturePageHero } from '../../../../feature/component/feature-page-hero/feature-page-hero';
import { FeaturePageShell } from '../../../../feature/component/feature-page-shell/feature-page-shell';
import { FeatureSpecTiles } from '../../../../feature/component/feature-spec-tiles/feature-spec-tiles';
import { FeatureStory } from '../../../../feature/component/feature-story/feature-story';
import { FeatureVersus } from '../../../../feature/component/feature-versus/feature-versus';
import { createFeatureGenerateMetadata } from '../../../../feature/utils/create-feature-generate-metadata.util';
import { PageLangParam, initLingui } from '../../../../i18n/init-lingui';

import { FEATURE_METADATA } from './metadata';

export const generateMetadata = createFeatureGenerateMetadata(FEATURE_METADATA);

export default async function NetWorthTrackerFeaturePage(props: PageLangParam) {
    const { lang } = await props.params;
    const i18n = initLingui(lang);

    const featureName = i18n._(FEATURE_METADATA.name);
    const firstShotAlt = t(i18n)`Budgie home screen with the total balance header above every account section`;

    return (
        <FeaturePageShell lang={lang} meta={FEATURE_METADATA}>
            <FeaturePageHero
                breadcrumbs={<FeatureBreadcrumbs current={featureName} locale={lang} />}
                heading={<Trans>Your net worth, one number</Trans>}
                tagline={
                    <Trans>
                        Bank, cash, deposit, crypto, and debt accounts all roll up into a single net-worth number on your home screen, with
                        multi-currency conversion baked in.
                    </Trans>
                }
            >
                <FeaturePageHero.Shot alt={firstShotAlt} locale={lang} scene="net-worth-tracker-1" slug="net-worth-tracker" />
            </FeaturePageHero>

            <FeatureStory>
                <FeatureStory.Intro heading={<Trans>Watch the number add up</Trans>}>
                    <Trans>Three screens, from the total on your home screen down to what you owe and what you are owed.</Trans>
                </FeatureStory.Intro>

                <FeatureStory.Step title={<Trans>One number, everything in it</Trans>}>
                    <Trans>Bank, cash, crypto and debt are already inside the figure at the top of Home.</Trans>
                </FeatureStory.Step>
                <FeatureStory.Shot alt={firstShotAlt} locale={lang} scene="net-worth-tracker-1" slug="net-worth-tracker">
                    <FeatureStory.Callout y={0.175}>
                        <Trans>Total in your base currency</Trans>
                    </FeatureStory.Callout>
                    <FeatureStory.Callout y={0.225}>
                        <Trans>Fiat and crypto, split out</Trans>
                    </FeatureStory.Callout>
                </FeatureStory.Shot>

                <FeatureStory.Step title={<Trans>Every currency, one total</Trans>}>
                    <Trans>A euro account keeps its own currency. The figure on Home counts what it is worth in yours today.</Trans>
                </FeatureStory.Step>
                <FeatureStory.Shot
                    alt={t(i18n)`Budgie home screen with a euro-denominated account listed under a total balance shown in dollars`}
                    locale={lang}
                    scene="multi-currency-1"
                    slug="multi-currency"
                >
                    <FeatureStory.Callout y={0.178}>
                        <Trans>Converted to your base currency</Trans>
                    </FeatureStory.Callout>
                    <FeatureStory.Callout y={0.655}>
                        <Trans>The account keeps its own</Trans>
                    </FeatureStory.Callout>
                </FeatureStory.Shot>

                <FeatureStory.Step title={<Trans>Debt counts, both directions</Trans>}>
                    <Trans>What you lent adds to your net worth. What you owe subtracts from it, down to the last repayment.</Trans>
                </FeatureStory.Step>
                <FeatureStory.Shot
                    alt={t(i18n)`Budgie home screen scrolled to the savings, you owe and owed to you groups with a subtotal on each one`}
                    locale={lang}
                    scene="net-worth-tracker-2"
                    slug="net-worth-tracker"
                >
                    <FeatureStory.Callout y={0.392}>
                        <Trans>What you owe subtracts</Trans>
                    </FeatureStory.Callout>
                    <FeatureStory.Callout y={0.596}>
                        <Trans>What you lent adds back</Trans>
                    </FeatureStory.Callout>
                </FeatureStory.Shot>
            </FeatureStory>

            <FeatureSpecTiles heading={<Trans>What goes into the figure</Trans>}>
                <FeatureSpecTiles.Tile title={<Trans>number at the top of Home</Trans>} value="1">
                    <Trans>Bank, cash, deposit, crypto and debt accounts already roll up into it.</Trans>
                </FeatureSpecTiles.Tile>
                <FeatureSpecTiles.Tile title={<Trans>currency you hold, converted for you</Trans>} value={<Trans>Every</Trans>}>
                    <Trans>Each account keeps its own currency while the total counts it in yours.</Trans>
                </FeatureSpecTiles.Tile>
                <FeatureSpecTiles.Tile title={<Trans>over which accounts count</Trans>} value={<Trans>Your call</Trans>}>
                    <Trans>Switch any account in or out of net worth.</Trans>
                </FeatureSpecTiles.Tile>
            </FeatureSpecTiles>

            <FeatureVersus
                heading={<Trans>More than a spending tracker</Trans>}
                lede={<Trans>Many expense apps stop at this month&apos;s spending. Budgie shows the whole balance sheet.</Trans>}
            >
                <FeatureVersus.Without title={<Trans>Many expense apps</Trans>}>
                    <FeatureVersus.Item>
                        <Trans>Often bank accounts only</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Often a single currency only</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Debts often treated as expenses</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Often no say in what counts</Trans>
                    </FeatureVersus.Item>
                </FeatureVersus.Without>
                <FeatureVersus.With title={<Trans>Budgie</Trans>}>
                    <FeatureVersus.Item>
                        <Trans>Bank, cash, deposit, crypto and debt</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Each account in its own currency</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Debts subtract from net worth</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Switch any account in or out</Trans>
                    </FeatureVersus.Item>
                </FeatureVersus.With>
            </FeatureVersus>

            <FeatureBenefits>
                <FeatureBenefits.Benefit icon={Scale} title={<Trans>Debts counted automatically</Trans>}>
                    <Trans>Liability and debt accounts subtract automatically; receivables add</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={Coins} title={<Trans>Every account in your currency</Trans>}>
                    <Trans>Background FX-rate refresh converts every account to your base currency</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={ToggleOn} title={<Trans>Choose what counts</Trans>}>
                    <Trans>Per-account &ldquo;include in net worth&rdquo; toggle — partial-truth balance is your call</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Included>
                    <FeatureBenefits.Item>
                        <Trans>Crypto holdings sit alongside your fiat accounts with the same UX</Trans>
                    </FeatureBenefits.Item>
                    <FeatureBenefits.Item>
                        <Trans>
                            Stocks, ETFs and crypto are grouped by asset on Home, merged across every broker, exchange and wallet, with a
                            total-return line beside the section total
                        </Trans>
                    </FeatureBenefits.Item>
                    <FeatureBenefits.Item>
                        <Trans>Tap an asset to open its market page</Trans>
                    </FeatureBenefits.Item>
                    <FeatureBenefits.Item>
                        <Trans>
                            Crypto and fund values use the price of their own day, and a value without a recent price is marked as estimated
                        </Trans>
                    </FeatureBenefits.Item>
                </FeatureBenefits.Included>
            </FeatureBenefits>

            <FeatureDetails>
                <FeatureDetails.Item title={<Trans>Why an expense tracker should also be a balance sheet</Trans>}>
                    <p>
                        <Trans>
                            Most expense apps stop at &ldquo;this month&apos;s spending.&rdquo; Budgie gives you the full balance-sheet view
                            — assets, liabilities, and the line they form between them — without spreadsheets.
                        </Trans>
                    </p>
                    <p>
                        <Trans>
                            Toggle &ldquo;include in net worth&rdquo; per account. A background task keeps exchange rates fresh so a Euro
                            savings account, a USDC wallet, and a UAH-denominated salary all show in your home currency.
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Item title={<Trans>Investments on Home</Trans>}>
                    <p>
                        <Trans>
                            Investments and Crypto each show one row per asset, however many brokers, wallets or exchanges hold it. The
                            section header carries the total and a total-return line beside it. See{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/stock-etf-tracking`}>
                                stock and ETF tracking
                            </Link>{' '}
                            and{' '}
                            <Link
                                className="font-semibold underline underline-offset-4"
                                href={`/${lang}/features/crypto-investment-tracking`}
                            >
                                crypto holdings
                            </Link>
                            .
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Guides locale={lang} slugs={FEATURE_METADATA.relatedArticleSlugs} />
            </FeatureDetails>

            <FeatureFaq locale={lang}>
                <FeatureFaq.Item
                    question={<Trans>Where do exchange rates come from?</Trans>}
                    answer={
                        <Trans>
                            A background task pulls exchange rates automatically and stores a snapshot on your device. No live rate broker
                            is queried at render time.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Can I exclude an account from net worth?</Trans>}
                    answer={
                        <Trans>
                            Yes. Each account has an &ldquo;Include in net worth&rdquo; toggle so you can keep, say, a business escrow
                            account separate from your personal balance sheet.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>How do crypto holdings price?</Trans>}
                    answer={
                        <Trans>
                            Crypto holdings are valued from the market history Budgie stores on device and refreshes in the background, so
                            pricing stays available without a live rate broker. Each entry uses the price of its own day, and a value
                            without a recent price is marked as estimated.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Is the home screen number always accurate?</Trans>}
                    answer={
                        <Trans>
                            As accurate as your most-recent balance + FX rate. Manual accounts hold whatever balance you set; bank-synced
                            accounts reconcile every sync.
                        </Trans>
                    }
                />
            </FeatureFaq>
        </FeaturePageShell>
    );
}
