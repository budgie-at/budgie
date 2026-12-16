import { Trans } from '@lingui/react/macro';
import Link from 'next/link';
import { ArrowRight } from 'reicon-react';

import type { ReactNode } from 'react';

interface Props {
    readonly href: string;
    readonly title: ReactNode;
    readonly scene: ReactNode;
    readonly children: ReactNode;
}

export const UseCaseSpotlight = ({ href, title, scene, children }: Props) => (
    <article className="uc-spotlight">
        <div className="uc-spotlight-media">{scene}</div>
        <div className="uc-spotlight-copy">
            <h2 className="text-xl md:text-2xl font-bold tracking-tight text-balance">{title}</h2>
            <p className="mt-3 text-base text-muted-foreground leading-relaxed text-pretty">{children}</p>
            <Link className="uc-spotlight-link" href={href}>
                <Trans>Read this story</Trans>
                <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
        </div>
    </article>
);
