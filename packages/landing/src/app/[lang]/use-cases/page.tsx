/* eslint-disable max-lines-per-function -- SEO page keeps unique content inline instead of registry-driven */
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import Link from 'next/link';
import { ArrowDown } from 'reicon-react';

import { FeaturePageCta } from '../../../feature/component/feature-page-cta/feature-page-cta';
import { FeaturePageFaqItem } from '../../../feature/component/feature-page-faq-item/feature-page-faq-item';
import { FeaturePageFaqSection } from '../../../feature/component/feature-page-faq-section/feature-page-faq-section';
import { FeaturePageHeading } from '../../../feature/component/feature-page-heading/feature-page-heading';
import { FeaturePageProse } from '../../../feature/component/feature-page-prose/feature-page-prose';
import { FeaturePageSection } from '../../../feature/component/feature-page-section/feature-page-section';
import { PillarHubBreadcrumbs } from '../../../feature/component/pillar-hub-breadcrumbs/pillar-hub-breadcrumbs';
import { PillarHubPageShell } from '../../../feature/component/pillar-hub-page-shell/pillar-hub-page-shell';
import { PillarHubSection } from '../../../feature/component/pillar-hub-section/pillar-hub-section';
import { createPillarHubGenerateMetadata } from '../../../feature/utils/create-pillar-hub-generate-metadata.util';
import { AppShot } from '../../../generic/component/app-shot/app-shot';
import { PageLangParam, initLingui } from '../../../i18n/init-lingui';
import { UseCaseFreeSource } from '../../../use-case/component/use-case-free-source/use-case-free-source';
import { UseCaseHero } from '../../../use-case/component/use-case-hero/use-case-hero';
import { UseCaseIndex } from '../../../use-case/component/use-case-index/use-case-index';
import { UseCaseScene } from '../../../use-case/component/use-case-scene/use-case-scene';
import { UseCaseSpotlight } from '../../../use-case/component/use-case-spotlight/use-case-spotlight';
import { UseCaseMotifEnum } from '../../../use-case/enum/use-case-motif.enum';

import { USE_CASES_HUB_METADATA } from './metadata';

export const generateMetadata = createPillarHubGenerateMetadata(USE_CASES_HUB_METADATA);

export default async function UseCasesHubPage(props: PageLangParam) {
    const { lang } = await props.params;
    const i18n = initLingui(lang);

    return (
        <PillarHubPageShell lang={lang} meta={USE_CASES_HUB_METADATA}>
            <UseCaseHero
                action={
                    <Link className="uc-hero-jump" href={`/${lang}/use-cases#guides`}>
                        <Trans>See all use cases</Trans>
                        <ArrowDown aria-hidden="true" className="size-5" />
                    </Link>
                }
                breadcrumbs={<PillarHubBreadcrumbs current={i18n._(USE_CASES_HUB_METADATA.title)} locale={lang} />}
                heading={<Trans>What would you like to track in Budgie?</Trans>}
                lede={
                    <Trans>
                        Start with a purchase, a shared bill or a trip you’re planning. These guides show how to record the money you spend
                        and use those records to plan ahead.
                    </Trans>
                }
                locale={lang}
                updatedAt={USE_CASES_HUB_METADATA.updatedAt}
            >
                <UseCaseSpotlight
                    href={`/${lang}/use-cases/personal-finances`}
                    scene={
                        <UseCaseScene
                            caption={
                                <Trans>
                                    Budgie groups uncategorized payments by merchant and suggests categories when it finds a match.
                                </Trans>
                            }
                            motif={UseCaseMotifEnum.ORBIT}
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
                    }
                    title={<Trans>Start with your everyday spending</Trans>}
                >
                    <Trans>
                        Record a cash purchase and check your card payments. At the end of the week, review any suggested categories and
                        choose one for payments Budgie couldn’t match.
                    </Trans>
                </UseCaseSpotlight>
            </UseCaseHero>

            <PillarHubSection id="guides">
                <FeaturePageHeading>
                    <Trans>Choose a guide</Trans>
                </FeaturePageHeading>
                <UseCaseIndex locale={lang} />
            </PillarHubSection>

            <FeaturePageSection>
                <FeaturePageHeading>
                    <Trans>How to pick your first account or budget</Trans>
                </FeaturePageHeading>
                <FeaturePageProse>
                    <Trans>
                        For everyday spending, start with the card you use most. Add your cash wallet if you often pay in cash. For a
                        household budget, pick one expense you share, like groceries, and agree on a limit for the month.
                    </Trans>
                </FeaturePageProse>
                <FeaturePageProse>
                    <Trans>
                        For a trip, choose a tag you can use for everything from train tickets to meals. That way you can review the whole
                        trip later, even if you paid from several accounts. The screenshots in these guides show the real app with fictional
                        names, balances and transactions.
                    </Trans>
                </FeaturePageProse>
                <FeaturePageProse>
                    <Trans>
                        Choose a guide for the task at hand. You can jump straight to subscriptions to check an upcoming renewal or open
                        debts and loans to record a repayment from a friend.
                    </Trans>
                </FeaturePageProse>
            </FeaturePageSection>

            <UseCaseFreeSource locale={lang} />

            <FeaturePageFaqSection locale={lang}>
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            If you already record purchases, try a guide that answers a specific question. For example, the freelancer guide
                            can help you separate work expenses from personal ones. If you’re new to tracking, the personal finances guide
                            walks you through your first weekly review.
                        </Trans>
                    }
                    question={<Trans>Which guide should I read first?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            You can track spending, set budgets, record debts, review recurring payments and save backup files on Android
                            and iPhone. iCloud sync, iCloud backup and household sharing require an iPhone or iPad with iCloud. Everyone you
                            invite needs one too.
                        </Trans>
                    }
                    question={<Trans>Do all of these work on Android?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={<Trans>No. Budgie is free. All the features in these guides are included without a subscription.</Trans>}
                    question={<Trans>Do any of these routines need a paid plan?</Trans>}
                />
            </FeaturePageFaqSection>

            <FeaturePageCta locale={lang} />
        </PillarHubPageShell>
    );
}
