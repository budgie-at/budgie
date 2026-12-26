import { Trans } from '@lingui/react/macro';

import { StoreButtons } from '../store-buttons/store-buttons';

export const CtaSection = () => (
    <section className="container" id="download">
        <div className="story-close dark">
            <img alt="" aria-hidden="true" decoding="async" loading="lazy" src="/stage/coins.avif" />

            <h2 className="story-title">
                <Trans>Take control of your money without handing it over</Trans>
            </h2>

            <p className="story-lede">
                <Trans>Free. No account. Start tracking in minutes.</Trans>
            </p>

            <StoreButtons className="story-actions justify-center" />
        </div>
    </section>
);
