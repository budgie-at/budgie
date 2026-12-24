/* eslint-disable max-lines-per-function -- SEO page keeps unique content inline instead of registry-driven */
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';

import { FeaturePageFaqItem } from '../../../../feature/component/feature-page-faq-item/feature-page-faq-item';
import { FeaturePageFaqSection } from '../../../../feature/component/feature-page-faq-section/feature-page-faq-section';
import { FeaturePageHeading } from '../../../../feature/component/feature-page-heading/feature-page-heading';
import { FeaturePageProse } from '../../../../feature/component/feature-page-prose/feature-page-prose';
import { FeaturePageSection } from '../../../../feature/component/feature-page-section/feature-page-section';
import { AppShot } from '../../../../generic/component/app-shot/app-shot';
import { PageLangParam, initLingui } from '../../../../i18n/init-lingui';
import { UseCaseBoundary } from '../../../../use-case/component/use-case-boundary/use-case-boundary';
import { UseCaseBreadcrumbs } from '../../../../use-case/component/use-case-breadcrumbs/use-case-breadcrumbs';
import { UseCaseHero } from '../../../../use-case/component/use-case-hero/use-case-hero';
import { UseCasePageShell } from '../../../../use-case/component/use-case-page-shell/use-case-page-shell';
import { UseCaseRoutine } from '../../../../use-case/component/use-case-routine/use-case-routine';
import { UseCaseScene } from '../../../../use-case/component/use-case-scene/use-case-scene';
import { createUseCaseGenerateMetadata } from '../../../../use-case/utils/create-use-case-generate-metadata.util';

import { FREELANCERS_USE_CASE_METADATA } from './metadata';

export const generateMetadata = createUseCaseGenerateMetadata(FREELANCERS_USE_CASE_METADATA);

export default async function FreelancersUseCasePage(props: PageLangParam) {
    const { lang } = await props.params;
    const i18n = initLingui(lang);

    return (
        <UseCasePageShell lang={lang} meta={FREELANCERS_USE_CASE_METADATA}>
            <UseCaseHero
                breadcrumbs={<UseCaseBreadcrumbs current={i18n._(FREELANCERS_USE_CASE_METADATA.title)} locale={lang} />}
                heading={<Trans>How long can your money last between projects?</Trans>}
                lede={
                    <Trans>
                        Three invoices paid one month, none the next. Tag work costs separately and see how long your money could cover a
                        monthly shortfall.
                    </Trans>
                }
            >
                <UseCaseScene
                    caption={<Trans>Runway shows your typical monthly shortfall and estimates how long your money will last.</Trans>}
                    motif={FREELANCERS_USE_CASE_METADATA.motif}
                >
                    <AppShot
                        alt={t(i18n)`Budgie Runway screen showing a monthly shortfall and a forecast of the remaining balance`}
                        locale={lang}
                        priority
                        scene="runway-1"
                        sizes="(min-width: 960px) 18.5rem, 14.5rem"
                        slug="runway"
                    />
                </UseCaseScene>
            </UseCaseHero>

            <FeaturePageSection>
                <FeaturePageHeading>
                    <Trans>Good months hide bad habits</Trans>
                </FeaturePageHeading>
                <FeaturePageProse>
                    <Trans>
                        When income arrives in lumps, the balance on a given day says very little. One large payment makes the month look
                        comfortable while the next two will be thin, and work purchases mixed in with groceries make it hard to see what
                        running your business actually costs you.
                    </Trans>
                </FeaturePageProse>
                <FeaturePageProse>
                    <Trans>
                        Budgie does not need you to be a company. Tag work payments, record each payment in the currency you received, and
                        let the runway estimate answer the question that matters between projects. How long can my money last?
                    </Trans>
                </FeaturePageProse>
            </FeaturePageSection>

            <UseCaseRoutine
                heading={<Trans>A Friday routine for irregular months</Trans>}
                lede={<Trans>Light enough to finish before the weekend, useful enough to keep doing all year.</Trans>}
            >
                <UseCaseRoutine.Step title={<Trans>Tag work costs as you go</Trans>}>
                    <Trans>
                        Add a Work tag to software, travel and equipment. Tags sit beside categories, so a laptop can be Electronics and
                        Work at the same time, and you can look at work costs on their own.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Record each payment as you received it</Trans>}>
                    <Trans>
                        Record every payment in the currency it arrived in, in an account held in that currency. Moving the money to your
                        everyday account is a transfer, so it is not counted as income a second time.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Watch runway, not just the balance</Trans>}>
                    <Trans>
                        Compare your usual income and expenses. Include or exclude one-off payments to see how they change your estimate.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>List your work costs when you need them</Trans>}>
                    <Trans>
                        Open analytics for the Work tag over any period to list what you spent on the job. Budgie does not decide what
                        counts for tax, so share the list with whoever prepares your return.
                    </Trans>
                </UseCaseRoutine.Step>
            </UseCaseRoutine>

            <UseCaseBoundary heading={<Trans>Budgie is a tracker, not an accountant</Trans>}>
                <UseCaseBoundary.Item>
                    <Trans>It does not calculate tax, file returns or decide what is deductible where you live.</Trans>
                </UseCaseBoundary.Item>
                <UseCaseBoundary.Item>
                    <Trans>
                        Runway needs at least three complete months of income and expense history. It does not count Savings or Deposit
                        accounts, and it cannot know about a contract that ends early or a bill you have not recorded yet.
                    </Trans>
                </UseCaseBoundary.Item>
                <UseCaseBoundary.Item>
                    <Trans>It does not send invoices or chase clients for late payments.</Trans>
                </UseCaseBoundary.Item>
            </UseCaseBoundary>

            <FeaturePageFaqSection locale={lang}>
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            Yes, with tags, separate accounts or both. Analytics can show any tag on its own, and transfers between your own
                            accounts are not counted as spending.
                        </Trans>
                    }
                    question={<Trans>Can I keep business and personal spending apart?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            No. Budgie keeps a tidy record of income and costs. An adviser or your local tax service decides what to do with
                            it.
                        </Trans>
                    }
                    question={<Trans>Will Budgie work out my taxes?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            When your typical expenses exceed your typical income, the gap is your monthly shortfall. Budgie estimates how
                            many months your eligible cash and bank balances can cover it. Savings and Deposit accounts do not count, and
                            crypto counts only if you switch it on. It is an estimate from your records, not a forecast of future work.
                        </Trans>
                    }
                    question={<Trans>How does Budgie estimate runway?</Trans>}
                />
            </FeaturePageFaqSection>
        </UseCasePageShell>
    );
}
