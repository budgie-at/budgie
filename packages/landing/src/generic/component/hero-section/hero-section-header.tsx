import { Trans } from '@lingui/react/macro';

import { Badge } from '../../../ui/badge';
import { StoreButtons } from '../store-buttons/store-buttons';

export const HeroSectionHeader = () => (
    <div className="hero-copy">
        <Badge className="hero-enter hero-badge rounded-full px-4 py-1.5 text-sm font-medium" variant="secondary">
            <Trans>Free on iOS and Android · No account</Trans>
        </Badge>

        <h1 className="hero-enter hero-title text-3xl md:text-4xl lg:text-5xl font-bold tracking-tight text-balance">
            <Trans>Your money. Your phone. Only yours.</Trans>
        </h1>

        <p className="hero-enter hero-lede text-base md:text-xl text-muted-foreground text-balance">
            <Trans>
                Offline-first expense tracker and budget planner with private bank sync, on-device AI, and encrypted iCloud backups on iOS —
                free, with no account and nothing uploaded to our cloud.
            </Trans>
        </p>

        <div className="hero-enter hero-action">
            <StoreButtons className="justify-center lg:justify-start" />
        </div>
    </div>
);
