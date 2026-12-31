import { Trans } from '@lingui/react/macro';
import { cn } from 'cn';

import { DonateLink } from '../donate-link/donate-link';
import { UkraineFlag } from '../ukraine-flag/ukraine-flag';

interface Props {
    readonly className?: string;
}

export const StandWithUkraineLink = ({ className }: Props) => (
    <DonateLink className={cn('inline-flex min-h-11 items-center gap-1.5', className)}>
        <UkraineFlag />
        <Trans>Stand with Ukraine</Trans>
        <span className="sr-only">
            <Trans>Donate to Come Back Alive</Trans>
        </span>
    </DonateLink>
);
