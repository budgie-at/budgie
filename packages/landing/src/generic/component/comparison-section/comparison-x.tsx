import { Trans } from '@lingui/react/macro';
import { X } from 'reicon-react';

export const ComparisonX = () => (
    <span className="inline-flex text-muted-foreground">
        <X aria-hidden="true" className="size-5" />
        <span className="sr-only">
            <Trans>No</Trans>
        </span>
    </span>
);
