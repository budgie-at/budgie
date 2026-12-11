import { Trans } from '@lingui/react/macro';
import Link from 'next/link';
import { ArrowRight } from 'reicon-react';

import { Motion } from '../../../generic/component/motion/motion';
import { StoreButtons } from '../../../generic/component/store-buttons/store-buttons';
import { UpdatedDate } from '../../../generic/component/updated-date/updated-date';

import type { ReactNode } from 'react';

interface Props {
    readonly locale: string;
    readonly heading: ReactNode;
    readonly tagline: ReactNode;
    readonly breadcrumbs: ReactNode;
    readonly children: ReactNode;
    readonly updatedAt: string;
}

export const PillarHubHero = ({ locale, heading, tagline, breadcrumbs, children, updatedAt }: Props) => (
    <section className="w-full pt-12 pb-16 md:pt-20 md:pb-24 bg-gradient-to-b from-pillar-tint to-background">
        <div className="container">
            <Motion className="max-w-4xl">
                {breadcrumbs}
                <h1 className="mt-6 text-3xl md:text-5xl font-bold tracking-tight">{heading}</h1>
                <p className="mt-4 text-lg md:text-xl text-muted-foreground max-w-2xl">{tagline}</p>
                <div className="mt-8 flex flex-col items-start gap-4 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6">
                    <StoreButtons />
                    <Link
                        className="inline-flex items-center gap-1 text-sm font-medium text-foreground underline-offset-4 hover:underline"
                        href={`/${locale}/features`}
                    >
                        <Trans>Browse all features</Trans>
                        <ArrowRight aria-hidden="true" className="size-4" />
                    </Link>
                </div>
                {children}
                <UpdatedDate className="mt-6 text-sm text-muted-foreground" date={updatedAt} locale={locale} />
            </Motion>
        </div>
    </section>
);
