/* eslint-disable max-lines-per-function */
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import Link from 'next/link';
import { Bank, Calculator, Hourglass, ShieldCheck, SliderHorizontal } from 'reicon-react';

import { FeatureBenefits } from '../../../../feature/component/feature-benefits/feature-benefits';
import { FeatureBreadcrumbs } from '../../../../feature/component/feature-breadcrumbs/feature-breadcrumbs';
import { FeatureDetails } from '../../../../feature/component/feature-details/feature-details';
import { FeatureFaq } from '../../../../feature/component/feature-faq/feature-faq';
import { FeaturePageHero } from '../../../../feature/component/feature-page-hero/feature-page-hero';
import { FeaturePageShell } from '../../../../feature/component/feature-page-shell/feature-page-shell';
import { FeatureProof } from '../../../../feature/component/feature-proof/feature-proof';
import { FeatureSpecTiles } from '../../../../feature/component/feature-spec-tiles/feature-spec-tiles';
import { FeatureStory } from '../../../../feature/component/feature-story/feature-story';
import { createFeatureGenerateMetadata } from '../../../../feature/utils/create-feature-generate-metadata.util';
import { PageLangParam, initLingui } from '../../../../i18n/init-lingui';

import { FEATURE_METADATA } from './metadata';

export const generateMetadata = createFeatureGenerateMetadata(FEATURE_METADATA);

export default async function DepositTrackingFeaturePage(props: PageLangParam) {
    const { lang } = await props.params;
    const i18n = initLingui(lang);

    const featureName = i18n._(FEATURE_METADATA.name);
    const firstShotAlt = t(
        i18n
    )`Budgie deposit account screen showing a $15,408.40 balance, a 4.35% interest rate, a January 1, 2027 maturity date, 120 days remaining and a $15,628.76 expected payout`;

    return (
        <FeaturePageShell lang={lang} meta={FEATURE_METADATA}>
            <FeaturePageHero
                breadcrumbs={<FeatureBreadcrumbs current={featureName} locale={lang} />}
                heading={<Trans>Savings deposits, kept separate</Trans>}
                tagline={
                    <Trans>
                        Track fixed-term savings as deposit accounts kept separate from everyday spending, with interest rate, maturity
                        date, days remaining, and expected payout.
                    </Trans>
                }
            >
                <FeaturePageHero.Shot alt={firstShotAlt} locale={lang} scene="deposit-tracking-1" slug="deposit-tracking" />
            </FeaturePageHero>

            <FeatureStory>
                <FeatureStory.Intro heading={<Trans>A fixed term, tracked like an account</Trans>}>
                    <Trans>
                        Budgie keeps a term deposit separate from the accounts you spend from, and shows what it will pay at maturity.
                    </Trans>
                </FeatureStory.Intro>

                <FeatureStory.Step title={<Trans>A deposit is not a savings account</Trans>}>
                    <Trans>
                        The account screen carries the current balance, the interest rate, the maturity date, the days remaining and a
                        calculated expected payout.
                    </Trans>
                </FeatureStory.Step>
                <FeatureStory.Shot alt={firstShotAlt} locale={lang} scene="deposit-tracking-1" slug="deposit-tracking">
                    <FeatureStory.Callout y={0.339}>
                        <Trans>Maturity date and days left</Trans>
                    </FeatureStory.Callout>
                    <FeatureStory.Callout y={0.395}>
                        <Trans>Expected payout estimate</Trans>
                    </FeatureStory.Callout>
                </FeatureStory.Shot>

                <FeatureStory.Step title={<Trans>Close it and the money moves</Trans>}>
                    <Trans>
                        Open the account menu and choose Close Deposit. Budgie first asks where the money went. A sheet then shows the
                        amount received, usually prefilled from the expected interest. Confirm, and Budgie moves the money and archives the
                        deposit.
                    </Trans>
                </FeatureStory.Step>
                <FeatureStory.Shot
                    alt={t(i18n)`Budgie deposit account screen with the account menu open showing the Edit and Close Deposit actions`}
                    locale={lang}
                    scene="deposit-tracking-2"
                    slug="deposit-tracking"
                >
                    <FeatureStory.Callout y={0.183}>
                        <Trans>Edit the deposit details</Trans>
                    </FeatureStory.Callout>
                    <FeatureStory.Callout y={0.221}>
                        <Trans>Close and move the balance</Trans>
                    </FeatureStory.Callout>
                </FeatureStory.Shot>
            </FeatureStory>

            <FeatureSpecTiles heading={<Trans>What a deposit shows you</Trans>}>
                <FeatureSpecTiles.Tile title={<Trans>figures on the deposit screen</Trans>} value="4">
                    <Trans>Interest rate, maturity date, days remaining and expected payout.</Trans>
                </FeatureSpecTiles.Tile>
                <FeatureSpecTiles.Tile title={<Trans>action to close and move the balance</Trans>} value="1">
                    <Trans>Close Deposit transfers what is left to the account you pick, then archives it.</Trans>
                </FeatureSpecTiles.Tile>
                <FeatureSpecTiles.Tile title={<Trans>offered as an expense source</Trans>} value={<Trans>Never</Trans>}>
                    <Trans>Deposits are left out when you choose which account pays.</Trans>
                </FeatureSpecTiles.Tile>
            </FeatureSpecTiles>

            <FeatureProof
                crop={
                    <FeatureProof.Crop
                        alt={t(
                            i18n
                        )`Budgie deposit account screen with the interest rate, maturity date, days remaining and expected payout`}
                        locale={lang}
                        scene="deposit-tracking-1"
                        slug="deposit-tracking"
                        y={0.25}
                    />
                }
                heading={<Trans>Check the payout math</Trans>}
                lede={<Trans>The expected payout is a simple estimate. The source shows exactly how it is worked out.</Trans>}
            >
                <FeatureProof.Fact icon={Calculator}>
                    <Trans>Payout is your balance plus interest for the days left</Trans>
                </FeatureProof.Fact>
                <FeatureProof.Fact icon={SliderHorizontal}>
                    <Trans>It needs both an interest rate and a maturity date</Trans>
                </FeatureProof.Fact>
                <FeatureProof.Source />
            </FeatureProof>

            <FeatureBenefits>
                <FeatureBenefits.Benefit icon={Bank} title={<Trans>Savings kept separate</Trans>}>
                    <Trans>Dedicated Deposit account type for fixed-term savings and locked principal</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={Hourglass} title={<Trans>Days left and expected payout</Trans>}>
                    <Trans>Days remaining and a simple-interest payout estimate from your balance, rate, and maturity date</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={ShieldCheck} title={<Trans>Principal stays protected</Trans>}>
                    <Trans>Deposit principal is protected from normal expense spending and cannot go negative</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Included>
                    <FeatureBenefits.Item>
                        <Trans>An interest rate and a maturity date for each deposit account</Trans>
                    </FeatureBenefits.Item>
                    <FeatureBenefits.Item>
                        <Trans>
                            Close a deposit into a selected destination account with a transfer — it is archived and can be restored
                        </Trans>
                    </FeatureBenefits.Item>
                    <FeatureBenefits.Item>
                        <Trans>
                            Close from a sheet with the amount received, usually prefilled with the principal plus expected interest, and
                            any difference is recorded as interest or a shortfall
                        </Trans>
                    </FeatureBenefits.Item>
                    <FeatureBenefits.Item>
                        <Trans>
                            When the bank pays the deposit out, a payout Budgie recognizes by its title and amount becomes a transfer from
                            the deposit, and a deposit paid out in full is closed
                        </Trans>
                    </FeatureBenefits.Item>
                    <FeatureBenefits.Item>
                        <Trans>&ldquo;Include in net worth&rdquo; stays available when a deposit should or should not count</Trans>
                    </FeatureBenefits.Item>
                    <FeatureBenefits.Item>
                        <Trans>Start a deposit from a synced bank expense, keeping the currency the payment was made in</Trans>
                    </FeatureBenefits.Item>
                    <FeatureBenefits.Item>
                        <Trans>Add a deposit straight from a bank connection, next to its synced accounts</Trans>
                    </FeatureBenefits.Item>
                </FeatureBenefits.Included>
            </FeatureBenefits>

            <FeatureDetails>
                <FeatureDetails.Item title={<Trans>Why deposits need their own account type</Trans>}>
                    <p>
                        <Trans>
                            A deposit is not everyday cash. Budgie treats it as a distinct account type so the principal stays separate from
                            normal spending accounts while still appearing in your broader account list.
                        </Trans>
                    </p>
                    <p>
                        <Trans>
                            Deposit accounts store an optional annual interest rate and maturity date. The account details screen uses those
                            to show days remaining and an expected payout estimate — simple interest on the current balance for the days
                            left — without pretending interest has automatically posted.
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Item title={<Trans>When the bank pays it out</Trans>}>
                    <p>
                        <Trans>
                            If you sync the bank account that receives the money, Budgie recognizes the payout of a manual deposit by its
                            title and amount and turns it into a transfer from the deposit. Interest above the principal is booked as
                            deposit interest. A smaller payout in the same currency is booked as a bank fee. A deposit paid out in full is
                            closed.
                        </Trans>
                    </p>
                    <p>
                        <Trans>
                            When you close a deposit by hand, Budgie can reuse a matching payout that has already synced instead of creating
                            a second transfer. Interest earned counts as passive income, which you can follow in{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/passive-income-tracking`}>
                                passive income tracking
                            </Link>
                            .
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Guides locale={lang} slugs={FEATURE_METADATA.relatedArticleSlugs} />
            </FeatureDetails>

            <FeatureFaq locale={lang}>
                <FeatureFaq.Item
                    question={<Trans>Can I spend from a deposit account?</Trans>}
                    answer={
                        <Trans>
                            No. Deposit accounts are excluded from normal expense source selection, and Budgie prevents deposit balances
                            from becoming negative.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Does Budgie automatically accrue deposit interest?</Trans>}
                    answer={
                        <Trans>
                            Not while the deposit is open. Budgie stores the interest rate and maturity date, then estimates the payout as
                            simple interest on the current balance for the days remaining. Interest is recorded when the deposit closes or
                            when a synced bank payout includes it.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>How do I close a deposit?</Trans>}
                    answer={
                        <Trans>
                            Use the Close Deposit action, select the destination account, and confirm. Enter the amount received; the
                            expected interest is prefilled. Budgie transfers the money to that account, records any interest or shortfall,
                            and archives the deposit. An archived deposit can be restored from Settings.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Can deposits be included in net worth?</Trans>}
                    answer={
                        <Trans>
                            Yes. Like other accounts, deposits have an &ldquo;include in net worth&rdquo; setting, so you can decide whether
                            a locked deposit belongs in your net worth view.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Can I start a deposit from a payment I already made?</Trans>}
                    answer={
                        <Trans>
                            Yes. Open the menu of an expense, such as a synced bank payment, and choose Start Deposit. Budgie creates the
                            deposit in the currency the payment was made in and turns the expense into the transfer that funds it.
                        </Trans>
                    }
                />
            </FeatureFaq>
        </FeaturePageShell>
    );
}
