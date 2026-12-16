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

import { EXPATS_USE_CASE_METADATA } from './metadata';

export const generateMetadata = createUseCaseGenerateMetadata(EXPATS_USE_CASE_METADATA);

export default async function ExpatsUseCasePage(props: PageLangParam) {
    const { lang } = await props.params;
    const i18n = initLingui(lang);

    return (
        <UseCasePageShell lang={lang} meta={EXPATS_USE_CASE_METADATA}>
            <UseCaseHero
                breadcrumbs={<UseCaseBreadcrumbs current={i18n._(EXPATS_USE_CASE_METADATA.title)} locale={lang} />}
                eyebrow={<Trans>For expats</Trans>}
                heading={<Trans>Track money at home and abroad</Trans>}
                lede={
                    <Trans>
                        Moving money to your own savings account back home? Record a transfer. Sending a gift to your parents? Record an
                        expense. The difference matters when you check how much you spent this month.
                    </Trans>
                }
                locale={lang}
                updatedAt={EXPATS_USE_CASE_METADATA.updatedAt}
            >
                <UseCaseScene
                    caption={<Trans>The transfer screen shows how much the receiving account would get at the displayed rate.</Trans>}
                    motif={EXPATS_USE_CASE_METADATA.motif}
                >
                    <AppShot
                        alt={t(i18n)`Budgie transfer screen showing the amount sent, the converted amount and the exchange rate`}
                        locale={lang}
                        priority
                        scene="account-transfers-2"
                        sizes="(min-width: 960px) 18.5rem, 14.5rem"
                        slug="account-transfers"
                    />
                </UseCaseScene>
            </UseCaseHero>

            <FeaturePageSection>
                <FeaturePageHeading>
                    <Trans>How much did you actually spend?</Trans>
                </FeaturePageHeading>
                <FeaturePageProse>
                    <Trans>
                        Say you earn euros and move part of each paycheck into a dollar account you own. Your euro balance falls, but the
                        money in your dollar account is still yours.
                    </Trans>
                </FeaturePageProse>
                <FeaturePageProse>
                    <Trans>
                        Record the move as a transfer in Budgie so the amount stays out of your spending total. If the bank charges a fee,
                        record that cost separately. Each balance stays in its original currency.
                    </Trans>
                </FeaturePageProse>
            </FeaturePageSection>

            <UseCaseRoutine
                heading={<Trans>How to track accounts in two currencies</Trans>}
                lede={<Trans>Use your bank statements to check the balances and both sides of each transfer.</Trans>}
            >
                <UseCaseRoutine.Step title={<Trans>Choose a currency for totals</Trans>}>
                    <Trans>
                        Set your default currency in Settings. If you plan your household budget in euros, for example, choose euros to see
                        your totals, reports and net worth in that currency.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Match each account to its statement</Trans>}>
                    <Trans>
                        Use the currency shown on each bank statement when you add the account. That way, you can check each balance against
                        the statement without converting it yourself.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Record transfers between your own accounts</Trans>}>
                    <Trans>
                        Choose the two accounts and enter the amount you sent. If Budgie has a saved rate, it can estimate the amount
                        received. Switch to the receiving account to enter the amount that actually arrived.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Record the transfer fee</Trans>}>
                    <Trans>
                        If your statement lists a separate fee, enter it in the transfer fee box. Check whether the bank already deducted it
                        from the amount received to avoid counting it twice.
                    </Trans>
                </UseCaseRoutine.Step>
            </UseCaseRoutine>

            <UseCaseBoundary heading={<Trans>What to know about exchange rates</Trans>}>
                <UseCaseBoundary.Item>
                    <Trans>
                        Budgie uses reference rates to estimate conversions. Your bank or transfer service may use a different rate.
                    </Trans>
                </UseCaseBoundary.Item>
                <UseCaseBoundary.Item>
                    <Trans>
                        Budgie can refresh rates online, including in the background. Offline conversions depend on which rates are already
                        saved on your phone.
                    </Trans>
                </UseCaseBoundary.Item>
                <UseCaseBoundary.Item>
                    <Trans>You send money through your bank or transfer service. Budgie keeps a record of the transfer.</Trans>
                </UseCaseBoundary.Item>
            </UseCaseBoundary>

            <FeaturePageFaqSection locale={lang}>
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            Check the deposit on your receiving account statement. Enter that amount in Budgie so the recorded transfer
                            reflects the rate your bank applied.
                        </Trans>
                    }
                    question={<Trans>What if my bank used a different rate?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            It depends on who receives it. A transfer to another account you own stays out of spending. Money you give to a
                            relative counts as spending when you record it as an expense.
                        </Trans>
                    }
                    question={<Trans>Does money sent home count as spending?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            Yes. Set your home currency as the default to see reports and totals in it. Individual accounts keep their
                            original currencies.
                        </Trans>
                    }
                    question={<Trans>Can I see totals in my home currency?</Trans>}
                />
            </FeaturePageFaqSection>
        </UseCasePageShell>
    );
}
