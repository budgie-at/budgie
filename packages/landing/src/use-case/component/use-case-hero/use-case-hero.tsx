import { StoreButtons } from '../../../generic/component/store-buttons/store-buttons';
import { UpdatedDate } from '../../../generic/component/updated-date/updated-date';

import type { ReactNode } from 'react';

interface Props {
    readonly locale: string;
    readonly breadcrumbs: ReactNode;
    readonly heading: ReactNode;
    readonly lede: ReactNode;
    readonly action?: ReactNode;
    readonly updatedAt: string;
    readonly children: ReactNode;
}

export const UseCaseHero = ({
    locale,
    breadcrumbs,
    heading,
    lede,
    action = <StoreButtons className="store-badges" />,
    updatedAt,
    children
}: Props) => (
    <section className="uc-hero">
        <div className="container uc-hero-grid">
            <div className="uc-hero-copy">
                {breadcrumbs}
                <h1 className="uc-hero-title">{heading}</h1>
                <p className="uc-hero-lede">{lede}</p>
            </div>
            <div className="uc-hero-media">{children}</div>
            <div className="uc-hero-action">{action}</div>
            <UpdatedDate className="uc-hero-meta" date={updatedAt} locale={locale} />
        </div>
    </section>
);
