/* eslint-disable max-lines-per-function -- SEO page keeps unique content inline instead of registry-driven */
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';

import { FeaturePageFaqItem } from '../../../../feature/component/feature-page-faq-item/feature-page-faq-item';
import { FeaturePageFaqSection } from '../../../../feature/component/feature-page-faq-section/feature-page-faq-section';
import { FeaturePageHeading } from '../../../../feature/component/feature-page-heading/feature-page-heading';
import { FeaturePageProse } from '../../../../feature/component/feature-page-prose/feature-page-prose';
import { FeaturePageSection } from '../../../../feature/component/feature-page-section/feature-page-section';
import { FeatureHeroFocusEnum } from '../../../../feature/enum/feature-hero-focus.enum';
import { AppShot } from '../../../../generic/component/app-shot/app-shot';
import { PageLangParam, initLingui } from '../../../../i18n/init-lingui';
import { UseCaseBoundary } from '../../../../use-case/component/use-case-boundary/use-case-boundary';
import { UseCaseBreadcrumbs } from '../../../../use-case/component/use-case-breadcrumbs/use-case-breadcrumbs';
import { UseCaseHero } from '../../../../use-case/component/use-case-hero/use-case-hero';
import { UseCasePageShell } from '../../../../use-case/component/use-case-page-shell/use-case-page-shell';
import { UseCaseRoutine } from '../../../../use-case/component/use-case-routine/use-case-routine';
import { UseCaseScene } from '../../../../use-case/component/use-case-scene/use-case-scene';
import { createUseCaseGenerateMetadata } from '../../../../use-case/utils/create-use-case-generate-metadata.util';

import { INVESTORS_USE_CASE_METADATA } from './metadata';

export const generateMetadata = createUseCaseGenerateMetadata(INVESTORS_USE_CASE_METADATA);

export default async function InvestorsUseCasePage(props: PageLangParam) {
    const { lang } = await props.params;
    const i18n = initLingui(lang);

    return (
        <UseCasePageShell lang={lang} meta={INVESTORS_USE_CASE_METADATA}>
            <UseCaseHero
                breadcrumbs={<UseCaseBreadcrumbs current={i18n._(INVESTORS_USE_CASE_METADATA.title)} locale={lang} />}
                eyebrow={<Trans>For investors</Trans>}
                heading={<Trans>See how your portfolio fits into your net worth</Trans>}
                lede={
                    <Trans>
                        Your shares can fall in value in the same month you pay down a loan. Budgie brings your investments, cash and debts
                        together so you can see how your overall balance changed.
                    </Trans>
                }
                locale={lang}
                updatedAt={INVESTORS_USE_CASE_METADATA.updatedAt}
            >
                <UseCaseScene
                    caption={<Trans>Compare the value of your shares with your bank balances.</Trans>}
                    focus={FeatureHeroFocusEnum.BOTTOM}
                    motif={INVESTORS_USE_CASE_METADATA.motif}
                >
                    <AppShot
                        alt={t(i18n)`Budgie home screen showing 25 BGTX shares, their value and two bank accounts`}
                        locale={lang}
                        priority
                        scene="stock-etf-tracking-1"
                        sizes="(min-width: 960px) 18.5rem, 14.5rem"
                        slug="stock-etf-tracking"
                    />
                </UseCaseScene>
            </UseCaseHero>

            <FeaturePageSection>
                <FeaturePageHeading>
                    <Trans>What changed besides the share price?</Trans>
                </FeaturePageHeading>
                <FeaturePageProse>
                    <Trans>
                        Suppose you use cash from savings to buy an ETF. Your portfolio grows, but you have less cash. If you track only the
                        fund, the purchase can look like a gain.
                    </Trans>
                </FeaturePageProse>
                <FeaturePageProse>
                    <Trans>
                        Include both accounts in your net worth and update the balances after the purchase. Budgie estimates the total in
                        your default currency using the quantities you record and the prices and exchange rates available.
                    </Trans>
                </FeaturePageProse>
            </FeaturePageSection>

            <UseCaseRoutine
                heading={<Trans>How to keep your net worth up to date</Trans>}
                lede={
                    <Trans>
                        Budgie can look up prices automatically. For holdings you track by hand, you keep the quantities up to date.
                    </Trans>
                }
            >
                <UseCaseRoutine.Step title={<Trans>Enter what you own</Trans>}>
                    <Trans>
                        Choose a stock, ETF or supported cryptocurrency and enter how much you own. After a purchase or sale, check the
                        quantity against your statement and update it in Budgie.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Include what you owe</Trans>}>
                    <Trans>
                        Add a car loan, mortgage or family loan as a debt account. Include it in your net worth and record repayments so the
                        outstanding balance reflects what you still owe.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Check the prices</Trans>}>
                    <Trans>
                        When your phone is online, Budgie can fetch prices in the background. Check the price history for a holding if its
                        value looks different from the figure on your statement.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Review the net worth chart</Trans>}>
                    <Trans>
                        Compare the total over time. A rise can reflect new savings, a change in market prices or a shift in exchange rates.
                        Adding an account to the total can also change the picture.
                    </Trans>
                </UseCaseRoutine.Step>
            </UseCaseRoutine>

            <UseCaseBoundary heading={<Trans>How to interpret the estimate</Trans>}>
                <UseCaseBoundary.Item>
                    <Trans>Your total depends on the accounts you include. Leaving out a loan can make your net worth look higher.</Trans>
                </UseCaseBoundary.Item>
                <UseCaseBoundary.Item>
                    <Trans>
                        Prices can be delayed or out of date. The value shown for a holding can differ from the price you could get if you
                        sold it.
                    </Trans>
                </UseCaseBoundary.Item>
                <UseCaseBoundary.Item>
                    <Trans>The balances shown here are examples. Budgie does not forecast returns.</Trans>
                </UseCaseBoundary.Item>
            </UseCaseBoundary>

            <FeaturePageFaqSection locale={lang}>
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            You can track stocks, ETFs and cryptocurrencies listed in Budgie. You can also include cash, savings, money you
                            owe and money others owe you.
                        </Trans>
                    }
                    question={<Trans>Which investments can I track?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            Budgie needs internet access to fetch prices. Even after an update, a price can lag behind the market. A price
                            update does not change the quantity you entered.
                        </Trans>
                    }
                    question={<Trans>How current are the prices?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            No. Budgie tracks your holdings and estimates their value. It does not recommend investments, place trades or
                            connect to your brokerage account.
                        </Trans>
                    }
                    question={<Trans>Does Budgie give investment advice?</Trans>}
                />
            </FeaturePageFaqSection>
        </UseCasePageShell>
    );
}
