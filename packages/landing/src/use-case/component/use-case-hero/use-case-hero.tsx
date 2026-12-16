import { isDefined } from '@rnw-community/shared';

import { StoreButtons } from '../../../generic/component/store-buttons/store-buttons';
import { UpdatedDate } from '../../../generic/component/updated-date/updated-date';

import type { ReactNode } from 'react';

interface Props {
    readonly locale: string;
    readonly breadcrumbs: ReactNode;
    readonly eyebrow?: ReactNode;
    readonly heading: ReactNode;
    readonly lede: ReactNode;
    readonly action?: ReactNode;
    readonly updatedAt: string;
    readonly children: ReactNode;
}

export const UseCaseHero = ({
    locale,
    breadcrumbs,
    eyebrow,
    heading,
    lede,
    action = <StoreButtons className="store-badges mt-8" />,
    updatedAt,
    children
}: Props) => (
    <section className="uc-hero">
        <div className="container uc-hero-grid">
            <div className="uc-hero-copy">
                {breadcrumbs}
                {isDefined(eyebrow) && <p className="uc-hero-eyebrow">{eyebrow}</p>}
                <h1 className="uc-hero-title">{heading}</h1>
                <p className="uc-hero-lede">{lede}</p>
                {action}
                <UpdatedDate className="mt-6 text-sm text-muted-foreground" date={updatedAt} locale={locale} />
            </div>
            <div className="uc-hero-media">{children}</div>
        </div>
    </section>
);
