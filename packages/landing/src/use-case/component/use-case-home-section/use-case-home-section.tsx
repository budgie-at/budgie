import { Trans } from '@lingui/react/macro';
import Link from 'next/link';
import { ArrowRight } from 'reicon-react';

import { USE_CASE_REGISTRY } from '../../constant/use-case-registry.constant';
import { UseCaseLinkList } from '../use-case-link-list/use-case-link-list';

interface Props {
    readonly locale: string;
}

export const UseCaseHomeSection = ({ locale }: Props) => (
    <section aria-labelledby="use-cases-home-heading" className="w-full py-8 md:py-16">
        <div className="container">
            <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="max-w-2xl">
                    <h2 className="text-2xl md:text-4xl font-bold tracking-tight text-balance" id="use-cases-home-heading">
                        <Trans>Find a way to manage money that fits your life</Trans>
                    </h2>
                    <p className="mt-3 text-base md:text-lg text-muted-foreground text-pretty">
                        <Trans>
                            Ten everyday situations, from cash and cards to family budgets, each with the screen that helps and where Budgie
                            stops.
                        </Trans>
                    </p>
                </div>
                <Link
                    className="inline-flex items-center gap-1 rounded-sm text-sm font-medium underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                    href={`/${locale}/use-cases`}
                >
                    <Trans>See all use cases</Trans>
                    <ArrowRight aria-hidden="true" className="size-4" />
                </Link>
            </div>
            <UseCaseLinkList locale={locale} entries={USE_CASE_REGISTRY} />
        </div>
    </section>
);
