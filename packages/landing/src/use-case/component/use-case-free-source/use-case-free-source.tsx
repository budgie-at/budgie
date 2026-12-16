import { Trans } from '@lingui/react/macro';
import Link from 'next/link';
import { ArrowRight, BranchUp } from 'reicon-react';

interface Props {
    readonly locale: string;
}

export const UseCaseFreeSource = ({ locale }: Props) => (
    <section className="w-full py-12 md:py-16">
        <div className="container">
            <div className="uc-free">
                <div className="min-w-0">
                    <h2 className="text-2xl md:text-3xl font-bold tracking-tight text-balance">
                        <Trans>Free forever. Public source code.</Trans>
                    </h2>
                    <p className="mt-4 max-w-2xl text-base md:text-lg text-muted-foreground leading-relaxed text-pretty">
                        <Trans>
                            Budgie has no subscription and no paid tier, and we promise to keep it free. You can inspect how Budgie handles
                            your financial data on GitHub, where the source is public under a source-available license.
                        </Trans>
                    </p>
                </div>
                <ul className="uc-free-links">
                    <li>
                        <Link className="uc-free-link" href="https://github.com/budgie-at/budgie" rel="noreferrer">
                            <BranchUp aria-hidden="true" className="size-4" />
                            <Trans>Source code on GitHub</Trans>
                        </Link>
                    </li>
                    <li>
                        <Link className="uc-free-link" href={`/${locale}/open-source`}>
                            <ArrowRight aria-hidden="true" className="size-4" />
                            <Trans>What source-available means</Trans>
                        </Link>
                    </li>
                    <li>
                        <Link className="uc-free-link" href={`/${locale}/legal/license`}>
                            <ArrowRight aria-hidden="true" className="size-4" />
                            <Trans>Read the license</Trans>
                        </Link>
                    </li>
                </ul>
            </div>
        </div>
    </section>
);
