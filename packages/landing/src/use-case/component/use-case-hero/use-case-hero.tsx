import { StoreButtons } from '../../../generic/component/store-buttons/store-buttons';

import type { ReactNode } from 'react';

interface Props {
    readonly breadcrumbs: ReactNode;
    readonly heading: ReactNode;
    readonly lede: ReactNode;
    readonly action?: ReactNode;
    readonly children: ReactNode;
}

export const UseCaseHero = ({ breadcrumbs, heading, lede, action = <StoreButtons className="store-badges" />, children }: Props) => (
    <section className="uc-hero">
        <div className="container uc-hero-grid">
            <div className="uc-hero-copy">
                {breadcrumbs}
                <h1 className="uc-hero-title">{heading}</h1>
                <p className="uc-hero-lede">{lede}</p>
            </div>
            <div className="uc-hero-media">{children}</div>
            <div className="uc-hero-action">{action}</div>
        </div>
    </section>
);
