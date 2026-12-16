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
import { UseCaseAppleNote } from '../../../../use-case/component/use-case-apple-note/use-case-apple-note';
import { UseCaseBoundary } from '../../../../use-case/component/use-case-boundary/use-case-boundary';
import { UseCaseBreadcrumbs } from '../../../../use-case/component/use-case-breadcrumbs/use-case-breadcrumbs';
import { UseCaseHero } from '../../../../use-case/component/use-case-hero/use-case-hero';
import { UseCasePageShell } from '../../../../use-case/component/use-case-page-shell/use-case-page-shell';
import { UseCaseRoutine } from '../../../../use-case/component/use-case-routine/use-case-routine';
import { UseCaseScene } from '../../../../use-case/component/use-case-scene/use-case-scene';
import { createUseCaseGenerateMetadata } from '../../../../use-case/utils/create-use-case-generate-metadata.util';

import { FAMILIES_USE_CASE_METADATA } from './metadata';

export const generateMetadata = createUseCaseGenerateMetadata(FAMILIES_USE_CASE_METADATA);

export default async function FamiliesUseCasePage(props: PageLangParam) {
    const { lang } = await props.params;
    const i18n = initLingui(lang);

    return (
        <UseCasePageShell lang={lang} meta={FAMILIES_USE_CASE_METADATA}>
            <UseCaseHero
                breadcrumbs={<UseCaseBreadcrumbs current={i18n._(FAMILIES_USE_CASE_METADATA.title)} locale={lang} />}
                eyebrow={<Trans>For families</Trans>}
                heading={<Trans>Plan the weekly shop and the yearly bills in one place</Trans>}
                lede={
                    <Trans>
                        School trips, car insurance, birthdays and a grocery bill that grows a little every month. Budgie gives the
                        household one budget with a limit per category and a plan for costs that arrive once a year.
                    </Trans>
                }
                locale={lang}
                updatedAt={FAMILIES_USE_CASE_METADATA.updatedAt}
            >
                <UseCaseScene
                    caption={
                        <Trans>
                            A monthly budget with its own limit for each category, groceries included. Set-asides and sharing are separate
                            steps and do not appear on this screen.
                        </Trans>
                    }
                    motif={FAMILIES_USE_CASE_METADATA.motif}
                >
                    <AppShot
                        alt={t(i18n)`Budgie budget details screen with a monthly budget bar and per-category limits`}
                        locale={lang}
                        priority
                        scene="budget-planning-2"
                        sizes="(min-width: 960px) 18.5rem, 14.5rem"
                        slug="budget-planning"
                    />
                </UseCaseScene>
            </UseCaseHero>

            <FeaturePageSection>
                <FeaturePageHeading>
                    <Trans>The expensive surprises are the ones you saw coming</Trans>
                </FeaturePageHeading>
                <FeaturePageProse>
                    <Trans>
                        Annual insurance, new school shoes in August, a holiday deposit in February. None of them is a surprise, yet each
                        still lands on one unlucky month. Meanwhile the grocery bill creeps up a few euros a week, and nobody notices until
                        the card statement.
                    </Trans>
                </FeaturePageProse>
                <FeaturePageProse>
                    <Trans>
                        Budgie keeps both views side by side. A monthly budget with category limits shows the everyday pace, and set-asides
                        spread a known future bill across the months before it is due.
                    </Trans>
                </FeaturePageProse>
            </FeaturePageSection>

            <UseCaseRoutine
                heading={<Trans>A family money routine</Trans>}
                lede={
                    <Trans>
                        Budgets and set-asides work on a single phone, Android included. Sharing with the rest of the household is optional
                        and comes last. It needs an iPhone or iPad signed in to iCloud for each person.
                    </Trans>
                }
            >
                <UseCaseRoutine.Step title={<Trans>Build the monthly budget</Trans>}>
                    <Trans>
                        Create a budget for the month and give groceries, children, transport and eating out their own limits. Category
                        limits stay inside the total, so the plan always adds up.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Turn yearly costs into set-asides</Trans>}>
                    <Trans>
                        Add the insurance renewal or school fees with an amount and a due date. Budgie works out how much to put aside each
                        period until then. It is a plan: no money moves unless you move it.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Check the pace halfway through</Trans>}>
                    <Trans>
                        The budget shows spent and remaining for each category, so you can ease off takeaways in week two instead of
                        discovering the overspend in week four.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Share a budget when everyone is ready</Trans>}>
                    <Trans>
                        A budget can be shared with family through iCloud, with its own switch, when each person uses an iPhone or iPad. A
                        shared budget counts spending from shared accounts only. Sharing an account also shares its history, and family
                        members can see and edit what you share.
                    </Trans>
                </UseCaseRoutine.Step>
            </UseCaseRoutine>

            <FeaturePageSection>
                <UseCaseAppleNote heading={<Trans>Family sharing needs Apple devices for every member</Trans>}>
                    <Trans>
                        Each person in the share needs Budgie on an iPhone or iPad signed in to iCloud. A budget on a single Android phone
                        works well for one person, but it cannot be shared.
                    </Trans>
                </UseCaseAppleNote>
            </FeaturePageSection>

            <UseCaseBoundary heading={<Trans>What a family budget in Budgie does not do</Trans>}>
                <UseCaseBoundary.Item>
                    <Trans>It does not hold or move money. A set-aside is a calculation you follow with your own transfers.</Trans>
                </UseCaseBoundary.Item>
                <UseCaseBoundary.Item>
                    <Trans>There are no separate child logins or read-only views. Anyone you share an account with can edit it.</Trans>
                </UseCaseBoundary.Item>
                <UseCaseBoundary.Item>
                    <Trans>
                        A shared budget only sees shared accounts. Spending on a private card stays out, even when it was for the family.
                    </Trans>
                </UseCaseBoundary.Item>
            </UseCaseBoundary>

            <FeaturePageFaqSection locale={lang}>
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            You give a future cost an amount and a due date. Budgie divides what is still needed by the periods left before
                            that date and shows how much to put aside each time. You decide when and where the money goes.
                        </Trans>
                    }
                    question={<Trans>How do set-asides for annual bills work?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            Not through the budget. A shared budget counts spending from shared accounts only, and accounts you never shared
                            stay private.
                        </Trans>
                    }
                    question={<Trans>Will a shared budget reveal my personal spending?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            Only for sharing. One person can run the family budget on an Android phone, an iPhone or an iPad. Sharing it
                            with other people needs an iPhone or iPad signed in to iCloud for each person involved.
                        </Trans>
                    }
                    question={<Trans>Do we need iCloud to budget as a family?</Trans>}
                />
            </FeaturePageFaqSection>
        </UseCasePageShell>
    );
}
