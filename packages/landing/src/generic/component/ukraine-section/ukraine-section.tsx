import { Trans } from '@lingui/react/macro';

import { Button } from '../../../ui/button';
import { DonateLink } from '../donate-link/donate-link';
import { UkraineFlag } from '../ukraine-flag/ukraine-flag';

export const UkraineSection = () => (
    <section className="container mb-8 flex flex-col items-center gap-5 text-center">
        <UkraineFlag className="h-6 w-9 rounded-sm" />

        <h2 className="text-2xl! md:text-3xl! font-bold text-balance">
            <Trans>
                russia must lose.
                <br />
                Ukraine must win.
            </Trans>
        </h2>

        <p className="max-w-xl text-base md:text-lg text-muted-foreground text-balance">
            <Trans>Ukraine is defending its people and its freedom. Every dollar helps its defenders.</Trans>
        </p>

        <Button asChild className="h-12 rounded-full px-4 sm:px-8" size="lg" variant="outline">
            <DonateLink>
                <Trans>Donate to Come Back Alive</Trans>
            </DonateLink>
        </Button>
    </section>
);
