/* eslint-disable max-lines-per-function -- SEO page keeps unique content inline instead of registry-driven */
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';

import { FeaturePageFaqItem } from '../../../../feature/component/feature-page-faq-item/feature-page-faq-item';
import { FeaturePageFaqSection } from '../../../../feature/component/feature-page-faq-section/feature-page-faq-section';
import { FeaturePageHeading } from '../../../../feature/component/feature-page-heading/feature-page-heading';
import { FeaturePageProse } from '../../../../feature/component/feature-page-prose/feature-page-prose';
import { FeaturePageSection } from '../../../../feature/component/feature-page-section/feature-page-section';
import { AppShot } from '../../../../generic/component/app-shot/app-shot';
import { AppStoreButton } from '../../../../generic/component/app-store-button/app-store-button';
import { PageLangParam, initLingui } from '../../../../i18n/init-lingui';
import { UseCaseAppleNote } from '../../../../use-case/component/use-case-apple-note/use-case-apple-note';
import { UseCaseBoundary } from '../../../../use-case/component/use-case-boundary/use-case-boundary';
import { UseCaseBreadcrumbs } from '../../../../use-case/component/use-case-breadcrumbs/use-case-breadcrumbs';
import { UseCaseHero } from '../../../../use-case/component/use-case-hero/use-case-hero';
import { UseCasePageShell } from '../../../../use-case/component/use-case-page-shell/use-case-page-shell';
import { UseCaseRoutine } from '../../../../use-case/component/use-case-routine/use-case-routine';
import { UseCaseScene } from '../../../../use-case/component/use-case-scene/use-case-scene';
import { UseCaseSecurityLink } from '../../../../use-case/component/use-case-security-link/use-case-security-link';
import { createUseCaseGenerateMetadata } from '../../../../use-case/utils/create-use-case-generate-metadata.util';

import { COUPLES_USE_CASE_METADATA } from './metadata';

export const generateMetadata = createUseCaseGenerateMetadata(COUPLES_USE_CASE_METADATA);

export default async function CouplesUseCasePage(props: PageLangParam) {
    const { lang } = await props.params;
    const i18n = initLingui(lang);

    return (
        <UseCasePageShell lang={lang} meta={COUPLES_USE_CASE_METADATA} storeActions={<AppStoreButton />}>
            <UseCaseHero
                action={
                    <div className="store-badges flex">
                        <AppStoreButton />
                    </div>
                }
                breadcrumbs={<UseCaseBreadcrumbs current={i18n._(COUPLES_USE_CASE_METADATA.title)} locale={lang} />}
                heading={<Trans>Share the joint account. Keep your own.</Trans>}
                lede={
                    <Trans>
                        Share the accounts you choose. Both of you need an iPhone or iPad signed in to iCloud. Your partner can see the
                        history and edit transactions in shared accounts.
                    </Trans>
                }
            >
                <UseCaseScene
                    caption={<Trans>Your Home screen lists your accounts by type so you can decide which ones to share.</Trans>}
                    motif={COUPLES_USE_CASE_METADATA.motif}
                >
                    <AppShot
                        alt={t(i18n)`Budgie Home screen with a total balance, a monthly budget and accounts grouped by type`}
                        locale={lang}
                        priority
                        scene="account-management-1"
                        sizes="(min-width: 960px) 18.5rem, 14.5rem"
                        slug="account-management"
                    />
                </UseCaseScene>
            </UseCaseHero>

            <FeaturePageSection>
                <FeaturePageHeading>
                    <Trans>One household, two sets of habits</Trans>
                </FeaturePageHeading>
                <FeaturePageProse>
                    <Trans>
                        A joint card pays the rent and the groceries. A personal account covers gifts, hobbies and the occasional surprise.
                        Maybe there is a savings goal you are building together. Putting all of it into one shared app means either
                        oversharing or keeping a second, quieter spreadsheet on the side.
                    </Trans>
                </FeaturePageProse>
                <FeaturePageProse>
                    <Trans>
                        In Budgie your accounts start private. You pick the ones that belong to both of you, and your partner sees those
                        accounts with their balances and their full history. Your partner can also edit them, so choose with that in mind.
                    </Trans>
                </FeaturePageProse>
            </FeaturePageSection>

            <UseCaseRoutine
                heading={<Trans>Setting up a shared view together</Trans>}
                lede={
                    <Trans>
                        Sharing runs through iCloud, so it works on iPhone and iPad. Both of you need Budgie on one of those devices, signed
                        in to iCloud.
                    </Trans>
                }
            >
                <UseCaseRoutine.Step title={<Trans>Track your own accounts first</Trans>}>
                    <Trans>
                        Start as you would alone. Add the joint card, your personal accounts and any savings, so the app reflects your real
                        money.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Choose exactly what to share</Trans>}>
                    <Trans>
                        Pick single accounts, or a whole bank or account type at once. Linked accounts, such as a card and the account
                        behind it, move together. Sharing everything also includes accounts you add later.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Review the history you are about to share</Trans>}>
                    <Trans>
                        Sharing an account also shares its past. That includes its transactions, money owed records, the rules on it and the
                        categories and tags it uses. Look through that history first, because your partner will see all of it and can edit
                        it.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Invite your partner</Trans>}>
                    <Trans>
                        The invitation goes out through the Apple share sheet to the person you send it to. Once your partner accepts,
                        either of you can add a payment or fix a category in the shared accounts.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Budget together if you want to</Trans>}>
                    <Trans>
                        A budget has its own sharing switch, separate from accounts. A shared budget counts spending from shared accounts
                        only, so a purchase on your private card never shows up in it.
                    </Trans>
                </UseCaseRoutine.Step>
            </UseCaseRoutine>

            <FeaturePageSection>
                <UseCaseAppleNote heading={<Trans>Sharing needs an iPhone or iPad on both sides</Trans>}>
                    <Trans>
                        Every person in the share needs Budgie on an iPhone or iPad signed in to iCloud. On Android, Budgie works for one
                        person without sharing.
                    </Trans>
                </UseCaseAppleNote>
                <UseCaseSecurityLink locale={lang} />
            </FeaturePageSection>

            <UseCaseBoundary heading={<Trans>What sharing does not do</Trans>}>
                <UseCaseBoundary.Item>
                    <Trans>Budgie does not split bills or send money between you. It shows the same accounts to both of you.</Trans>
                </UseCaseBoundary.Item>
                <UseCaseBoundary.Item>
                    <Trans>
                        Only the organizer can stop sharing or remove someone. A member who chooses to leave keeps a copy of the shared data
                        on their device. If the organizer removes a member or stops sharing, the shared data is removed from that
                        member&apos;s device the next time it syncs.
                    </Trans>
                </UseCaseBoundary.Item>
                <UseCaseBoundary.Item>
                    <Trans>
                        Shared accounts travel through iCloud, so they depend on the security of each person&apos;s Apple account.
                    </Trans>
                </UseCaseBoundary.Item>
            </UseCaseBoundary>

            <FeaturePageFaqSection locale={lang}>
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            No. Only the accounts you choose appear on your partner&apos;s device. If you choose to share everything, every
                            current and future account is included, so pick that only if it is what you both want.
                        </Trans>
                    }
                    question={<Trans>Can my partner see my private accounts?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            Yes. Everyone in the share can add, edit or delete payments in a shared account and can see its earlier history.
                            Share an account only when you are both comfortable with that.
                        </Trans>
                    }
                    question={<Trans>Can my partner edit shared accounts?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            No. Sharing uses iCloud, so every participant needs an iPhone or iPad. Each of you can still track your own
                            money in Budgie on Android.
                        </Trans>
                    }
                    question={<Trans>Can we share between an iPhone and an Android phone?</Trans>}
                />
            </FeaturePageFaqSection>
        </UseCasePageShell>
    );
}
