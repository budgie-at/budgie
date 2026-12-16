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

import { TRAVELERS_USE_CASE_METADATA } from './metadata';

export const generateMetadata = createUseCaseGenerateMetadata(TRAVELERS_USE_CASE_METADATA);

export default async function TravelersUseCasePage(props: PageLangParam) {
    const { lang } = await props.params;
    const i18n = initLingui(lang);

    return (
        <UseCasePageShell lang={lang} meta={TRAVELERS_USE_CASE_METADATA}>
            <UseCaseHero
                breadcrumbs={<UseCaseBreadcrumbs current={i18n._(TRAVELERS_USE_CASE_METADATA.title)} locale={lang} />}
                eyebrow={<Trans>For travelers</Trans>}
                heading={<Trans>Track travel expenses in airplane mode</Trans>}
                lede={
                    <Trans>
                        Pay cash at the market or use a card at the hotel. You can enter either purchase by hand, add a trip tag and check
                        how much of your budget is left, even offline.
                    </Trans>
                }
                locale={lang}
                updatedAt={TRAVELERS_USE_CASE_METADATA.updatedAt}
            >
                <UseCaseScene
                    caption={<Trans>Create a tag for your trip or choose one from the list.</Trans>}
                    focus={FeatureHeroFocusEnum.BOTTOM}
                    motif={TRAVELERS_USE_CASE_METADATA.motif}
                >
                    <AppShot
                        alt={t(i18n)`Budgie tag picker with a search box, a Create tag option and existing tags`}
                        locale={lang}
                        priority
                        scene="transaction-tags-1"
                        sizes="(min-width: 960px) 18.5rem, 14.5rem"
                        slug="transaction-tags"
                    />
                </UseCaseScene>
            </UseCaseHero>

            <FeaturePageSection>
                <FeaturePageHeading>
                    <Trans>Keep everyday bills out of your trip budget</Trans>
                </FeaturePageHeading>
                <FeaturePageProse>
                    <Trans>
                        Your rent might come out of your account while you are in Lisbon. You might also pay for the flight months before
                        you leave. The dates on your bank statement only tell part of the story.
                    </Trans>
                </FeaturePageProse>
                <FeaturePageProse>
                    <Trans>
                        In Budgie, you choose which expenses belong to the trip with a tag. An event budget counts expenses with that tag
                        within the dates you set. You can include an early booking without counting your rent.
                    </Trans>
                </FeaturePageProse>
            </FeaturePageSection>

            <UseCaseRoutine
                heading={<Trans>Before, during and after the trip</Trans>}
                lede={<Trans>Start with the first expense you want to count, even if you are still at home.</Trans>}
            >
                <UseCaseRoutine.Step title={<Trans>Create a trip tag</Trans>}>
                    <Trans>
                        Give the tag a name you will recognize later, such as Lisbon in May. Add it to the flight, hotel deposit and any
                        other bookings you have already paid for.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Set an event budget</Trans>}>
                    <Trans>
                        Choose the trip tag, a currency and a spending limit. Set the start date early enough to cover your first booking
                        and the end date to include your last day of travel.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Keep cash in its own account</Trans>}>
                    <Trans>
                        When you withdraw money, record a transfer to a cash account in the local currency. Log purchases from that account
                        so you can compare its balance with the cash in your wallet.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Record purchases as you go</Trans>}>
                    <Trans>
                        Enter the amount, choose the account and add the trip tag. If you rely on bank sync for card purchases, add the tag
                        when those payments appear.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Review the trip on the way home</Trans>}>
                    <Trans>
                        Filter by the trip tag to check the dates on early bookings. Then clear the filter and look for recent purchases you
                        forgot to tag.
                    </Trans>
                </UseCaseRoutine.Step>
            </UseCaseRoutine>

            <UseCaseBoundary heading={<Trans>What can change your trip total?</Trans>}>
                <UseCaseBoundary.Item>
                    <Trans>
                        An untagged dinner stays out of the budget, even on the first night. A tagged hotel deposit also stays out if you
                        paid it before the budget began.
                    </Trans>
                </UseCaseBoundary.Item>
                <UseCaseBoundary.Item>
                    <Trans>
                        Offline conversions depend on rates already saved on your phone. Budgie needs internet access to fetch updated
                        rates.
                    </Trans>
                </UseCaseBoundary.Item>
                <UseCaseBoundary.Item>
                    <Trans>
                        If you connected a bank, new card payments can appear after you reconnect and the bank makes them available. Check
                        for purchases you already entered by hand.
                    </Trans>
                </UseCaseBoundary.Item>
            </UseCaseBoundary>

            <FeaturePageFaqSection locale={lang}>
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            Yes. You can add, edit and review payments on your phone while offline. Bank sync, iCloud sync and exchange rate
                            updates need internet access.
                        </Trans>
                    }
                    question={<Trans>Can I track expenses abroad without mobile data?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            An expense needs the trip tag and a date within the budget period. Both the start and end dates count.
                        </Trans>
                    }
                    question={<Trans>What counts toward a trip budget?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            Yes. Give each trip its own tag and event budget. Even if you book two trips on the same day, you can review
                            each one separately.
                        </Trans>
                    }
                    question={<Trans>Can I track more than one trip at a time?</Trans>}
                />
            </FeaturePageFaqSection>
        </UseCasePageShell>
    );
}
