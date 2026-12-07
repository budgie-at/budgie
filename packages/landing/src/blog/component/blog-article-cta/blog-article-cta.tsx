import { Trans } from '@lingui/react/macro';

import { AppStoreButton } from '../../../generic/component/app-store-button/app-store-button';
import { Motion } from '../../../generic/component/motion/motion';

export const BlogArticleCta = () => (
    <section className="w-full py-16 md:py-24 bg-muted/50">
        <div className="container px-4 md:px-6 max-w-4xl">
            <Motion>
                <div className="text-center space-y-4">
                    <h2 className="text-2xl md:text-3xl font-bold tracking-tight">
                        <Trans>Ready to Take Control of Your Financial Privacy?</Trans>
                    </h2>

                    <p className="text-lg text-muted-foreground">
                        <Trans>Budgie is available now on the App Store. Download it and experience truly private expense tracking.</Trans>
                    </p>

                    <AppStoreButton className="h-12" />
                </div>
            </Motion>
        </div>
    </section>
);
