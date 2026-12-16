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

import { DEBTS_AND_LOANS_USE_CASE_METADATA } from './metadata';

export const generateMetadata = createUseCaseGenerateMetadata(DEBTS_AND_LOANS_USE_CASE_METADATA);

export default async function DebtsAndLoansUseCasePage(props: PageLangParam) {
    const { lang } = await props.params;
    const i18n = initLingui(lang);

    return (
        <UseCasePageShell lang={lang} meta={DEBTS_AND_LOANS_USE_CASE_METADATA}>
            <UseCaseHero
                breadcrumbs={<UseCaseBreadcrumbs current={i18n._(DEBTS_AND_LOANS_USE_CASE_METADATA.title)} locale={lang} />}
                eyebrow={<Trans>For debts and loans</Trans>}
                heading={<Trans>Keep track of what you owe and who owes you</Trans>}
                lede={
                    <Trans>
                        You lent a friend money for a rental deposit and borrowed from your parents for a car. Record each loan and
                        repayment in Budgie to see how much is left on each side.
                    </Trans>
                }
                locale={lang}
                updatedAt={DEBTS_AND_LOANS_USE_CASE_METADATA.updatedAt}
            >
                <UseCaseScene
                    caption={
                        <Trans>The debt account shows how much you lent, how much your friend has paid back and what they still owe.</Trans>
                    }
                    motif={DEBTS_AND_LOANS_USE_CASE_METADATA.motif}
                >
                    <AppShot
                        alt={t(
                            i18n
                        )`Budgie debt screen showing the amount still to receive, the percentage returned, and the returned and lent totals`}
                        locale={lang}
                        priority
                        scene="debt-tracking-2"
                        sizes="(min-width: 960px) 18.5rem, 14.5rem"
                        slug="debt-tracking"
                    />
                </UseCaseScene>
            </UseCaseHero>

            <FeaturePageSection>
                <FeaturePageHeading>
                    <Trans>How much of the deposit is still outstanding?</Trans>
                </FeaturePageHeading>
                <FeaturePageProse>
                    <Trans>
                        Say you lent a friend €600 for a deposit. They sent you €150 by bank transfer and handed you €50 in cash a few weeks
                        later. Your bank statement shows only one of those repayments.
                    </Trans>
                </FeaturePageProse>
                <FeaturePageProse>
                    <Trans>
                        Record both repayments in the same debt account. You can now see the €200 your friend has returned and the €400 they
                        still owe. If you also borrowed money for a car, keep that loan in a separate account.
                    </Trans>
                </FeaturePageProse>
            </FeaturePageSection>

            <UseCaseRoutine
                heading={<Trans>Tracking a loan from first transfer to last</Trans>}
                lede={<Trans>The same steps work whether the money went out or came in.</Trans>}
            >
                <UseCaseRoutine.Step title={<Trans>Record the loan</Trans>}>
                    <Trans>
                        Create a debt account for the person and say which way the money went, then record the amount on the day it changed
                        hands.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Log repayments as they arrive</Trans>}>
                    <Trans>
                        Enter the amount you paid or received and the account you used. Each repayment you record reduces the balance and
                        updates the percentage repaid.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Decide which debts to include in net worth</Trans>}>
                    <Trans>
                        For accounts you include in net worth, money owed to you adds to the total and money you owe reduces it. Check which
                        accounts are included before you compare the total with your cash balance.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Keep the record after it is settled</Trans>}>
                    <Trans>
                        Once you record the final repayment, the balance reaches zero. You can still look back at the dates and amounts if
                        either of you has a question later.
                    </Trans>
                </UseCaseRoutine.Step>
            </UseCaseRoutine>

            <UseCaseBoundary heading={<Trans>What Budgie leaves to you</Trans>}>
                <UseCaseBoundary.Item>
                    <Trans>
                        Recording a repayment does not send money or schedule an automatic payment. Budgie does not collect debts or contact
                        the other person.
                    </Trans>
                </UseCaseBoundary.Item>
                <UseCaseBoundary.Item>
                    <Trans>A record in Budgie is not a contract, and the app gives no lending or legal advice.</Trans>
                </UseCaseBoundary.Item>
                <UseCaseBoundary.Item>
                    <Trans>
                        On iPhone and iPad, people you invite to share a debt account through iCloud can see its history and edit the
                        account.
                    </Trans>
                </UseCaseBoundary.Item>
            </UseCaseBoundary>

            <FeaturePageFaqSection locale={lang}>
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            Yes. When you create a debt account, choose whether you lent or borrowed the money. Record repayments against
                            that loan. Only accounts included in net worth affect that total.
                        </Trans>
                    }
                    question={<Trans>Can I track money I borrowed as well as money I lent?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            Yes. Choose your cash wallet when you record the repayment. The debt balance will reflect the cash you paid or
                            received.
                        </Trans>
                    }
                    question={<Trans>Can I record a repayment made in cash?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={<Trans>No. Budgie keeps your own record. Asking for the money back is still up to you.</Trans>}
                    question={<Trans>Will Budgie remind the other person to pay me back?</Trans>}
                />
            </FeaturePageFaqSection>
        </UseCasePageShell>
    );
}
