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
                heading={<Trans>Keep track of what you owe and who owes you</Trans>}
                lede={
                    <Trans>
                        You lent a friend money for a rental deposit and borrowed from your parents for a car. Record each loan and
                        repayment in Budgie to see how much is left on each side.
                    </Trans>
                }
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
                    <Trans>How much of the loan is still outstanding?</Trans>
                </FeaturePageHeading>
                <FeaturePageProse>
                    <Trans>
                        Say you lent a friend €600 for a rental deposit. They sent you €150 by bank transfer and handed you €50 in cash.
                        Only the transfer appears in your bank account.
                    </Trans>
                </FeaturePageProse>
                <FeaturePageProse>
                    <Trans>
                        Attach the €150 income from your bank and the €50 cash income you added yourself to the same debt. You can now see
                        the €200 your friend has returned and the €400 they still owe. If you also borrowed money for a car, keep that loan
                        in a separate debt account.
                    </Trans>
                </FeaturePageProse>
            </FeaturePageSection>

            <UseCaseRoutine
                heading={<Trans>Tracking a loan from first transfer to last</Trans>}
                lede={<Trans>The same steps work whether the money went out or came in.</Trans>}
            >
                <UseCaseRoutine.Step title={<Trans>Record the loan</Trans>}>
                    <Trans>
                        Add a debt account, choose You gave money or You received money, and enter Amount lent or Amount borrowed. Choose
                        From account or To account if you want Budgie to add the transaction, dated today. If the money already moved and
                        your balances show it, leave that account empty to avoid adding a new transaction. If you already recorded the money
                        you borrowed as income, press and hold that income in the transaction list. Choose Attach debt, then New borrowed
                        debt.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Attach repayments as they arrive</Trans>}>
                    <Trans>
                        If the repayment is already in Budgie, use that entry. Otherwise add it once. It must be an income when a friend
                        repays you, or an expense when you repay money you borrowed. Use a transaction that hasn&apos;t been split. It can
                        be uncategorized. Press and hold it in the list, choose Attach debt and pick the debt. The opposite direction adds
                        to the debt instead. For earlier repayments without a transaction, use Already returned or Already repaid. Count
                        each repayment only once.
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
                        Once you attach the final repayment, the balance reaches zero. The debt account still lists each attached payment
                        with its own date, so you can look back later.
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
                            Yes. When you create a debt account, choose You gave money or You received money. Attach each repayment to that
                            debt. Only accounts included in net worth affect that total.
                        </Trans>
                    }
                    question={<Trans>Can I track money I borrowed as well as money I lent?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            Yes. Add the cash you received as an income in your cash account, or the cash you paid as an expense. Then open
                            it, choose Attach debt and pick the debt. The debt balance then follows that payment.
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
