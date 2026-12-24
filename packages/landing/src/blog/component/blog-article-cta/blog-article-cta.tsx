import { Trans } from '@lingui/react/macro';

import { Motion } from '../../../generic/component/motion/motion';
import { StoreButtons } from '../../../generic/component/store-buttons/store-buttons';

export const BlogArticleCta = () => (
    <section className="w-full py-16 md:py-24 bg-muted/50">
        <div className="container px-4 md:px-6 max-w-4xl">
            <Motion>
                <div className="text-center">
                    <h2 className="text-2xl md:text-3xl font-bold tracking-tight text-balance">
                        <Trans>Ready to take control of your financial privacy?</Trans>
                    </h2>

                    <p className="mt-4 text-lg text-muted-foreground text-balance">
                        <Trans>Truly private expense tracking. No account needed.</Trans>
                    </p>

                    <div className="mt-8">
                        <StoreButtons className="justify-center" />
                    </div>
                </div>
            </Motion>
        </div>
    </section>
);
