/* eslint-disable react/jsx-max-depth */

import { Trans } from '@lingui/react/macro';
import Link from 'next/link';
import { BranchUp } from 'reicon-react';

import { APP_STORE_URL, GOOGLE_PLAY_URL } from '../../constant/app-store.constant';
import { getCurrentYear } from '../../utils/get-current-year.util';
import { Logo } from '../logo/logo';
import { StandWithUkraineLink } from '../stand-with-ukraine-link/stand-with-ukraine-link';

const linkClassName = 'text-muted-foreground hover:text-foreground transition-colors';

interface Props {
    lang: string;
}

// eslint-disable-next-line max-lines-per-function
export const Footer = async ({ lang }: Props) => {
    const year = await getCurrentYear();

    return (
        <footer className="@container w-full border-t bg-background/95 backdrop-blur-xs">
            <div className="container flex flex-col gap-8 py-10 wrap-anywhere @5xl:py-16">
                <div className="grid gap-8 @min-[18rem]:grid-cols-2 @3xl:grid-cols-3 @5xl:grid-cols-5">
                    <div className="space-y-4 @min-[18rem]:col-span-2 @min-[40rem]:col-span-1">
                        <Link
                            prefetch={false}
                            className="flex items-center gap-2 font-bold hover:opacity-80 transition-opacity"
                            href={`/${lang}`}
                        >
                            <Logo />

                            <span>
                                <Trans>Budgie</Trans>
                            </span>
                        </Link>

                        <p className="text-sm text-muted-foreground">
                            <Trans>
                                The privacy-first expense tracker that keeps your financial data on your device and, on iOS, synced through
                                your own iCloud.
                            </Trans>
                        </p>

                        <div className="flex gap-4">
                            <Link className={linkClassName} href="https://github.com/budgie-at/budgie">
                                <BranchUp className="size-5" />

                                <span className="sr-only">
                                    <Trans>GitHub</Trans>
                                </span>
                            </Link>

                            <Link className={linkClassName} href="https://x.com/budgie_at">
                                <svg
                                    className="size-5"
                                    fill="none"
                                    height="24"
                                    stroke="currentColor"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth="2"
                                    viewBox="0 0 24 24"
                                    width="24"
                                    xmlns="http://www.w3.org/2000/svg"
                                >
                                    <path d="M22 4s-.7 2.1-2 3.4c1.6 10-9.4 17.3-18 11.6 2.2.1 4.4-.6 6-2C3 15.5.5 9.6 3 5c2.2 2.6 5.6 4.1 9 4-.9-4.2 4-6.6 7-3.8 1.1 0 3-1.2 3-1.2z" />
                                </svg>

                                <span className="sr-only">
                                    <Trans>Twitter</Trans>
                                </span>
                            </Link>
                        </div>
                    </div>

                    <div className="space-y-4">
                        <p className="text-sm font-bold">
                            <Trans>App</Trans>
                        </p>

                        <ul className="space-y-2 text-sm">
                            <li>
                                <Link prefetch={false} className={linkClassName} href={`/${lang}/features/eu-bank-sync`}>
                                    <Trans>EU Bank Sync</Trans>
                                </Link>
                            </li>
                            <li>
                                <Link prefetch={false} className={linkClassName} href={`/${lang}/features/family-sharing`}>
                                    <Trans>Family Sharing</Trans>
                                </Link>
                            </li>
                            <li>
                                <Link prefetch={false} className={linkClassName} href={`/${lang}/features/receipt-scanning`}>
                                    <Trans>Receipt Scanning</Trans>
                                </Link>
                            </li>
                            <li>
                                <Link prefetch={false} className={linkClassName} href={`/${lang}/features/budget-planning`}>
                                    <Trans>Budget Planning</Trans>
                                </Link>
                            </li>
                            <li>
                                <Link prefetch={false} className={linkClassName} href={`/${lang}/features/net-worth-tracker`}>
                                    <Trans>Net Worth</Trans>
                                </Link>
                            </li>
                            <li>
                                <Link className={linkClassName} href={APP_STORE_URL} rel="noreferrer">
                                    <Trans>Download on the App Store</Trans>
                                </Link>
                            </li>
                            <li>
                                <Link className={linkClassName} href={GOOGLE_PLAY_URL} rel="noreferrer">
                                    <Trans>Get it on Google Play</Trans>
                                </Link>
                            </li>
                        </ul>
                    </div>

                    <div className="space-y-4">
                        <p className="text-sm font-bold">
                            <Trans>Features</Trans>
                        </p>

                        <ul className="space-y-2 text-sm">
                            <li>
                                <Link prefetch={false} className={linkClassName} href={`/${lang}/privacy`}>
                                    <Trans>Privacy Architecture</Trans>
                                </Link>
                            </li>
                            <li>
                                <Link prefetch={false} className={linkClassName} href={`/${lang}/offline-first`}>
                                    <Trans>Offline-First</Trans>
                                </Link>
                            </li>
                            <li>
                                <Link prefetch={false} className={linkClassName} href={`/${lang}/bank-sync`}>
                                    <Trans>Bank Sync &amp; Imports</Trans>
                                </Link>
                            </li>
                            <li>
                                <Link prefetch={false} className={linkClassName} href={`/${lang}/ai-features`}>
                                    <Trans>On-Device AI</Trans>
                                </Link>
                            </li>
                            <li>
                                <Link prefetch={false} className={linkClassName} href={`/${lang}/security`}>
                                    <Trans>Security &amp; Encryption</Trans>
                                </Link>
                            </li>
                            <li>
                                <Link prefetch={false} className={linkClassName} href={`/${lang}/open-source`}>
                                    <Trans>Source-Available</Trans>
                                </Link>
                            </li>
                            <li>
                                <Link prefetch={false} className={linkClassName} href={`/${lang}/features`}>
                                    <Trans>All Features</Trans>
                                </Link>
                            </li>
                            <li>
                                <Link prefetch={false} className={linkClassName} href={`/${lang}/use-cases`}>
                                    <Trans>Use Cases</Trans>
                                </Link>
                            </li>
                        </ul>
                    </div>

                    <div className="space-y-4">
                        <p className="text-sm font-bold">
                            <Trans>Resources</Trans>
                        </p>

                        <ul className="space-y-2 text-sm">
                            <li>
                                <Link prefetch={false} className={linkClassName} href={`/${lang}/blog`}>
                                    <Trans>Blog</Trans>
                                </Link>
                            </li>
                            <li>
                                <Link prefetch={false} className={linkClassName} href={`/${lang}/changelog`}>
                                    <Trans>Changelog</Trans>
                                </Link>
                            </li>
                            <li>
                                <Link className={linkClassName} href="https://github.com/budgie-at/budgie">
                                    <Trans>Source Code</Trans>
                                </Link>
                            </li>
                            <li>
                                <Link prefetch={false} className={linkClassName} href={`/${lang}/blog/ynab-alternatives-privacy`}>
                                    <Trans>YNAB Alternatives</Trans>
                                </Link>
                            </li>
                            <li>
                                <Link prefetch={false} className={linkClassName} href={`/${lang}/blog/mint-shutdown-private-alternative`}>
                                    <Trans>Mint Alternatives</Trans>
                                </Link>
                            </li>
                            <li>
                                <Link prefetch={false} className={linkClassName} href={`/${lang}/blog/cloud-budgeting-privacy-risks`}>
                                    <Trans>Privacy Guide</Trans>
                                </Link>
                            </li>
                        </ul>
                    </div>

                    <div className="space-y-4">
                        <p className="text-sm font-bold">
                            <Trans>Legal</Trans>
                        </p>

                        <ul className="space-y-2 text-sm">
                            <li>
                                <Link prefetch={false} className={linkClassName} href={`/${lang}/legal/privacy-policy`}>
                                    <Trans>Privacy Policy</Trans>
                                </Link>
                            </li>
                            <li>
                                <Link prefetch={false} className={linkClassName} href={`/${lang}/legal/terms-of-service`}>
                                    <Trans>Terms of Service</Trans>
                                </Link>
                            </li>
                            <li>
                                <Link prefetch={false} className={linkClassName} href={`/${lang}/legal/license`}>
                                    <Trans>License</Trans>
                                </Link>
                            </li>
                        </ul>
                    </div>
                </div>

                <div className="flex flex-col gap-4 @min-[40rem]:flex-row justify-between items-center border-t border-border/40 pt-8">
                    <div className="space-y-1 text-center @min-[40rem]:text-left">
                        <p className="text-xs text-muted-foreground">
                            <Trans>&copy; {year} Budgie. All rights reserved.</Trans>
                        </p>

                        <p className="text-xs text-muted-foreground">
                            <Trans>Google Play and the Google Play logo are trademarks of Google LLC.</Trans>
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
                        <StandWithUkraineLink className="basis-full justify-center text-xs text-muted-foreground hover:text-foreground transition-colors @min-[40rem]:basis-auto" />

                        <Link
                            prefetch={false}
                            className="text-xs text-muted-foreground hover:text-foreground transition-colors"
                            href={`/${lang}/legal/privacy-policy`}
                        >
                            <Trans>Privacy Policy</Trans>
                        </Link>

                        <Link
                            prefetch={false}
                            className="text-xs text-muted-foreground hover:text-foreground transition-colors"
                            href={`/${lang}/legal/terms-of-service`}
                        >
                            <Trans>Terms of Service</Trans>
                        </Link>

                        <Link
                            prefetch={false}
                            className="text-xs text-muted-foreground hover:text-foreground transition-colors"
                            href={`/${lang}/legal/license`}
                        >
                            <Trans>Source-Available License</Trans>
                        </Link>
                    </div>
                </div>
            </div>
        </footer>
    );
};
