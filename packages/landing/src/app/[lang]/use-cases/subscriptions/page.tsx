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
import { UseCaseSceneDetail } from '../../../../use-case/component/use-case-scene-detail/use-case-scene-detail';
import { UseCaseScene } from '../../../../use-case/component/use-case-scene/use-case-scene';
import { UseCaseSceneDetailEnum } from '../../../../use-case/enum/use-case-scene-detail.enum';
import { UseCaseSceneFitEnum } from '../../../../use-case/enum/use-case-scene-fit.enum';
import { createUseCaseGenerateMetadata } from '../../../../use-case/utils/create-use-case-generate-metadata.util';

import { SUBSCRIPTIONS_USE_CASE_METADATA } from './metadata';

export const generateMetadata = createUseCaseGenerateMetadata(SUBSCRIPTIONS_USE_CASE_METADATA);

export default async function SubscriptionsUseCasePage(props: PageLangParam) {
    const { lang } = await props.params;
    const i18n = initLingui(lang);

    return (
        <UseCasePageShell lang={lang} meta={SUBSCRIPTIONS_USE_CASE_METADATA}>
            <UseCaseHero
                breadcrumbs={<UseCaseBreadcrumbs current={i18n._(SUBSCRIPTIONS_USE_CASE_METADATA.title)} locale={lang} />}
                heading={<Trans>Spot repeat charges and plan for renewals</Trans>}
                lede={
                    <Trans>
                        Budgie looks for repeated charges in your payment history, from streaming services to gym memberships. Check
                        expected renewals on the calendar and turn on reminders for the ones you want to review.
                    </Trans>
                }
            >
                <UseCaseScene
                    caption={
                        <Trans>Three repeat charges due on the same day, each still to pay, with the day&apos;s total above them.</Trans>
                    }
                    fit={UseCaseSceneFitEnum.FULL}
                    motif={SUBSCRIPTIONS_USE_CASE_METADATA.motif}
                >
                    <UseCaseSceneDetail detail={UseCaseSceneDetailEnum.DUE_PAYMENTS}>
                        <AppShot
                            alt={t(i18n)`Netflix, Spotify and Gym Membership due November 15 in Budgie, each amount still to pay`}
                            locale={lang}
                            priority
                            scene="recurring-payments-calendar-2"
                            sizes="(min-width: 960px) 32.5rem, 110vw"
                            slug="recurring-payments-calendar"
                        />
                    </UseCaseSceneDetail>
                </UseCaseScene>
            </UseCaseHero>

            <FeaturePageSection>
                <FeaturePageHeading>
                    <Trans>Which payments are worth a closer look?</Trans>
                </FeaturePageHeading>
                <FeaturePageProse>
                    <Trans>
                        A small monthly charge for cloud storage can be easy to overlook. An annual renewal might be the first time in
                        months you think about an app you tried last winter.
                    </Trans>
                </FeaturePageProse>
                <FeaturePageProse>
                    <Trans>
                        Look back at the last few payments for each service. If you have two similar charges, check whether you pay for
                        separate plans or still have a subscription on an old account.
                    </Trans>
                </FeaturePageProse>
            </FeaturePageSection>

            <UseCaseRoutine
                heading={<Trans>From forgotten charges to a renewal calendar</Trans>}
                lede={<Trans>The more months of history Budgie has, the more patterns it can recognize.</Trans>}
            >
                <UseCaseRoutine.Step title={<Trans>Start with your payment history</Trans>}>
                    <Trans>
                        Record payments as you make them or connect a supported bank. Include charges on other cards if you use different
                        accounts for work and personal subscriptions.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Check the matches</Trans>}>
                    <Trans>
                        Detected recurring payments appear with an amount and the next expected date. Confirm the real ones and dismiss
                        anything that is not a subscription.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Read the calendar</Trans>}>
                    <Trans>
                        Select a day to see the expected charges and their total. If several fall just before payday, check how much you
                        expect to have in the account that covers them.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Choose your reminders</Trans>}>
                    <Trans>
                        Choose how many days ahead to get a reminder, or leave reminders off. Notifications include the expected amount even
                        when Budgie is locked. Your phone may show it on the lock screen.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Cancel where you signed up</Trans>}>
                    <Trans>
                        When something has to go, cancel it with the provider or in the store where you subscribed, then dismiss it in
                        Budgie.
                    </Trans>
                </UseCaseRoutine.Step>
            </UseCaseRoutine>

            <UseCaseBoundary heading={<Trans>Limits worth knowing</Trans>}>
                <UseCaseBoundary.Item>
                    <Trans>Budgie cannot cancel subscriptions or contact providers. It only shows you what repeats.</Trans>
                </UseCaseBoundary.Item>
                <UseCaseBoundary.Item>
                    <Trans>
                        A first payment gives Budgie too little history to spot a pattern. Irregular charges can be hard to recognize even
                        after several payments.
                    </Trans>
                </UseCaseBoundary.Item>
                <UseCaseBoundary.Item>
                    <Trans>
                        Expected dates and amounts come from your history. A provider can still change the price or the billing day.
                    </Trans>
                </UseCaseBoundary.Item>
            </UseCaseBoundary>

            <FeaturePageFaqSection locale={lang}>
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            No. Cancel in the provider&apos;s account or the app store where you subscribed. Budgie shows what you pay for
                            and when.
                        </Trans>
                    }
                    question={<Trans>Can Budgie cancel a subscription for me?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            Yes, if your phone displays notification previews. Reminders include the expected amount even with app lock on.
                            You can turn off reminders for that payment or hide previews in your phone settings.
                        </Trans>
                    }
                    question={<Trans>Do reminders show amounts on the lock screen?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            Budgie looks for payments of similar amounts at regular intervals. You can confirm or dismiss the matches.
                        </Trans>
                    }
                    question={<Trans>How does Budgie spot recurring payments?</Trans>}
                />
            </FeaturePageFaqSection>
        </UseCasePageShell>
    );
}
