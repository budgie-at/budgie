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

import { PERSONAL_FINANCES_USE_CASE_METADATA } from './metadata';

export const generateMetadata = createUseCaseGenerateMetadata(PERSONAL_FINANCES_USE_CASE_METADATA);

export default async function PersonalFinancesUseCasePage(props: PageLangParam) {
    const { lang } = await props.params;
    const i18n = initLingui(lang);

    return (
        <UseCasePageShell lang={lang} meta={PERSONAL_FINANCES_USE_CASE_METADATA}>
            <UseCaseHero
                breadcrumbs={<UseCaseBreadcrumbs current={i18n._(PERSONAL_FINANCES_USE_CASE_METADATA.title)} locale={lang} />}
                eyebrow={<Trans>For your own money</Trans>}
                heading={<Trans>See where your money went this month</Trans>}
                lede={
                    <Trans>
                        Cash for lunch, a card for groceries, a parking fee you already forgot. Budgie keeps all of it in one ledger on your
                        phone and helps you sort the pile into categories.
                    </Trans>
                }
                locale={lang}
                updatedAt={PERSONAL_FINANCES_USE_CASE_METADATA.updatedAt}
            >
                <UseCaseScene
                    caption={
                        <Trans>
                            The Categorize screen shows payments without a category, grouped by merchant. Each group gets a suggested
                            category when one is available, which you can accept or change.
                        </Trans>
                    }
                    motif={PERSONAL_FINANCES_USE_CASE_METADATA.motif}
                >
                    <AppShot
                        alt={t(i18n)`Budgie Categorize screen with suggested categories beneath merchant names`}
                        locale={lang}
                        priority
                        scene="bulk-categorize-transactions-1"
                        sizes="(min-width: 960px) 18.5rem, 14.5rem"
                        slug="bulk-categorize-transactions"
                    />
                </UseCaseScene>
            </UseCaseHero>

            <FeaturePageSection>
                <FeaturePageHeading>
                    <Trans>Small payments add up before you notice</Trans>
                </FeaturePageHeading>
                <FeaturePageProse>
                    <Trans>
                        Most months nobody overspends on one big thing. Money leaks out through coffee, delivery fees and the cash that
                        never shows up in a banking app. A bank app shows only its own cards, so seeing all of your spending can mean
                        opening several apps and adding the numbers by hand.
                    </Trans>
                </FeaturePageProse>
                <FeaturePageProse>
                    <Trans>
                        Budgie starts without an account or a sign-up. You add the accounts you really use, such as a cash wallet, a debit
                        card and a savings pot, and every payment you record lands in one ledger stored on your phone.
                    </Trans>
                </FeaturePageProse>
            </FeaturePageSection>

            <UseCaseRoutine
                heading={<Trans>A simple weekly routine</Trans>}
                lede={
                    <Trans>
                        Five steps you can repeat once a week. None of them needs a bank connection, and you can add one later if typing
                        card payments gets tiring.
                    </Trans>
                }
            >
                <UseCaseRoutine.Step title={<Trans>Add the money you carry</Trans>}>
                    <Trans>
                        Create a cash account next to your cards. When you pay in cash, record it from the plus button with the amount, the
                        account and a category. It works without a signal.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Bring in card payments</Trans>}>
                    <Trans>
                        Import a statement you downloaded from your bank, or connect a supported bank, so you are not retyping what the bank
                        already knows. Each account can work its own way.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Clear the uncategorized pile</Trans>}>
                    <Trans>
                        Open Categorize. Payments without a category are grouped by merchant, and Budgie suggests a category for a group
                        when it can. Accept the right suggestions, change the wrong ones, and the whole group is filed at once.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Put a limit where money leaks</Trans>}>
                    <Trans>
                        Give groceries, eating out or transport a monthly limit. The budget shows what is spent and what is left while the
                        month is still running, not after the statement arrives.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Glance at the month, then close the app</Trans>}>
                    <Trans>
                        Analytics break the month down by category and tag, and each slice opens the payments behind it. Spot the one habit
                        worth changing and leave the rest alone.
                    </Trans>
                </UseCaseRoutine.Step>
            </UseCaseRoutine>

            <UseCaseBoundary heading={<Trans>Where Budgie stops</Trans>}>
                <UseCaseBoundary.Item>
                    <Trans>
                        Suggestions cover the groups Budgie can match. Anything without a suggestion waits in the list until you pick a
                        category yourself.
                    </Trans>
                </UseCaseBoundary.Item>
                <UseCaseBoundary.Item>
                    <Trans>
                        Budgie records and organizes what already happened. It does not move money, pay bills or act at your bank on your
                        behalf.
                    </Trans>
                </UseCaseBoundary.Item>
                <UseCaseBoundary.Item>
                    <Trans>Cash only appears if you record it. No app can know about a banknote you never entered.</Trans>
                </UseCaseBoundary.Item>
            </UseCaseBoundary>

            <FeaturePageFaqSection locale={lang}>
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            No. You can track everything by hand, import statements you download yourself, or connect a supported bank
                            later. Mixing methods is fine: a cash wallet by hand, a card through an import.
                        </Trans>
                    }
                    question={<Trans>Do I need to connect my bank to track my spending?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            It suggests categories for groups of uncategorized payments when a suggestion is available, and you decide which
                            to accept. Rules you create can file future payments from the same merchant. Payments without a suggestion stay
                            in the list for you.
                        </Trans>
                    }
                    question={<Trans>Does Budgie categorize every payment for me?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            Yes. Tracking, budgets, categorizing and backup files work on Android and iPhone. Sync between your own devices
                            through iCloud and sharing with family are available on iPhone and iPad only.
                        </Trans>
                    }
                    question={<Trans>Does this routine work on Android?</Trans>}
                />
            </FeaturePageFaqSection>
        </UseCasePageShell>
    );
}
