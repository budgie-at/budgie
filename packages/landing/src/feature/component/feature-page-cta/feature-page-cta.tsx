import { Trans } from '@lingui/react/macro';
import Link from 'next/link';
import { ArrowRight } from 'reicon-react';

import { Motion } from '../../../generic/component/motion/motion';
import { StoreButtons } from '../../../generic/component/store-buttons/store-buttons';

import type { ReactNode } from 'react';

interface Props {
    readonly locale: string;
    readonly storeActions?: ReactNode;
}

export const FeaturePageCta = ({ locale, storeActions = <StoreButtons className="justify-center" /> }: Props) => (
    <section className="w-full py-16 md:py-24 bg-muted/50">
        <div className="container px-4 md:px-6 max-w-4xl">
            <Motion className="text-center">
                <h2 className="text-2xl md:text-3xl font-bold tracking-tight text-balance">
                    <Trans>Ready to take Budgie for a spin?</Trans>
                </h2>
                <p className="mt-4 text-lg text-muted-foreground text-balance">
                    <Trans>Private by design. No account needed.</Trans>
                </p>
                <div className="mt-8 flex flex-col items-center gap-5">
                    {storeActions}
                    <Link
                        className="inline-flex items-center gap-1 text-sm font-medium text-foreground underline-offset-4 hover:underline"
                        href={`/${locale}/features`}
                    >
                        <Trans>Browse all features</Trans>
                        <ArrowRight aria-hidden="true" className="size-4" />
                    </Link>
                </div>
            </Motion>
        </div>
    </section>
);
