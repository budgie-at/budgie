import { isDefined } from '@rnw-community/shared';

import { StoreButtons } from '../../../generic/component/store-buttons/store-buttons';
import { FeaturePageHeroShot } from '../feature-page-hero-shot/feature-page-hero-shot';
import { FeatureTrustStrip } from '../feature-trust-strip/feature-trust-strip';

import type { ReactNode } from 'react';

interface Props {
    readonly heading: ReactNode;
    readonly tagline: ReactNode;
    readonly breadcrumbs: ReactNode;
    readonly children?: ReactNode;
    readonly storeActions?: ReactNode;
}

const FeaturePageHeroRoot = ({ heading, tagline, breadcrumbs, children, storeActions = <StoreButtons /> }: Props) => (
    <section className="feature-hero w-full">
        <div className="feature-hero-grid container" data-stage={isDefined(children)}>
            <div className="feature-hero-copy">
                {breadcrumbs}
                <h1 className="feature-hero-title hero-enter hero-title">{heading}</h1>
                <p className="feature-hero-lede hero-enter hero-lede">{tagline}</p>
                <div className="mt-8 hero-enter hero-lede">{storeActions}</div>
                <FeatureTrustStrip />
            </div>
            {children}
        </div>
    </section>
);

export const FeaturePageHero = Object.assign(FeaturePageHeroRoot, {
    Shot: FeaturePageHeroShot
});
