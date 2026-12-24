import { Trans } from '@lingui/react/macro';

import { AppStoreBadgeSurfaceEnum } from '../../enum/app-store-badge-surface.enum';
import { StoreButtons } from '../store-buttons/store-buttons';

export const CtaSection = () => (
    <section className="w-full bg-primary py-16 text-primary-foreground md:py-24" id="download">
        <div className="container">
            <div className="mx-auto flex max-w-2xl flex-col items-center text-center">
                <h2 className="text-2xl md:text-3xl font-bold tracking-tight text-balance">
                    <Trans>Take control of your money without handing it over</Trans>
                </h2>

                <p className="mt-4 text-lg text-primary-foreground/90 text-balance">
                    <Trans>Free. No account. Start tracking in minutes.</Trans>
                </p>

                <div className="mt-8 flex w-full justify-center">
                    <StoreButtons
                        buttonClassName="ring-offset-primary focus-visible:ring-primary-foreground"
                        className="justify-center"
                        surface={AppStoreBadgeSurfaceEnum.INVERTED}
                    />
                </div>
            </div>
        </div>
    </section>
);
