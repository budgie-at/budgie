import { Trans } from '@lingui/react/macro';
import Link from 'next/link';
import { ArrowRight } from 'reicon-react';

import { USE_CASE_REGISTRY } from '../../constant/use-case-registry.constant';
import { UseCaseLinkList } from '../use-case-link-list/use-case-link-list';

interface Props {
    readonly locale: string;
    readonly current: string;
}

export const UseCaseMore = ({ locale, current }: Props) => {
    const others = USE_CASE_REGISTRY.filter(useCase => useCase.slug !== current);

    return (
        <nav aria-labelledby="use-case-more-heading" className="w-full py-12 md:py-16">
            <div className="container">
                <div className="flex flex-wrap items-end justify-between gap-4">
                    <h2 className="text-2xl md:text-3xl font-bold tracking-tight text-balance" id="use-case-more-heading">
                        <Trans>Other ways people use Budgie</Trans>
                    </h2>
                    <Link
                        className="inline-flex items-center gap-1 rounded-sm text-sm font-medium underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                        href={`/${locale}/use-cases`}
                    >
                        <Trans>All use cases</Trans>
                        <ArrowRight aria-hidden="true" className="size-4" />
                    </Link>
                </div>
                <UseCaseLinkList locale={locale} entries={others} />
            </div>
        </nav>
    );
};
