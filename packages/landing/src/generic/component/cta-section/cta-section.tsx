import { Trans } from '@lingui/react/macro';

import { AppStoreButton } from '../app-store-button/app-store-button';

export const CtaSection = () => (
    <section className="w-full bg-primary py-8 text-primary-foreground md:py-20" id="download">
        <div className="container">
            <div className="mx-auto flex max-w-2xl flex-col items-center gap-6 text-center">
                <h2 className="text-2xl md:text-4xl font-bold tracking-tight text-balance">
                    <Trans>Take control of your money without handing it over</Trans>
                </h2>

                <p className="text-base md:text-lg text-primary-foreground/90 text-pretty">
                    <Trans>Budgie is available now on the App Store for iPhone. Download it and start tracking in minutes.</Trans>
                </p>

                <div className="flex w-full justify-center">
                    <AppStoreButton />
                </div>
            </div>
        </div>
    </section>
);
