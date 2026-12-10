import { Trans } from '@lingui/react/macro';

import { Badge } from '../../../ui/badge';
import { AppStoreButton } from '../app-store-button/app-store-button';

export const HeroSectionHeader = () => (
    <div className="hero-copy">
        <Badge className="hero-enter hero-badge rounded-full px-4 py-1.5 text-sm font-medium" variant="secondary">
            <Trans>Free on iOS and Android · No account</Trans>
        </Badge>

        <h1 className="hero-enter hero-title text-3xl md:text-4xl lg:text-5xl font-bold tracking-tight text-balance">
            <Trans>Your money. Your phone. Not our server.</Trans>
        </h1>

        <p className="hero-enter hero-lede text-base md:text-xl text-muted-foreground text-balance">
            <Trans>
                Offline-first expense tracker and budget planner with private bank sync, on-device AI, and encrypted iCloud backups — no
                subscription, no vendor cloud.
            </Trans>
        </p>

        <div className="hero-enter hero-action">
            <AppStoreButton />
        </div>
    </div>
);
