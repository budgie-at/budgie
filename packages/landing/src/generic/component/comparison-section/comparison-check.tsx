import { Trans } from '@lingui/react/macro';
import { Check } from 'reicon-react';

export const ComparisonCheck = () => (
    <span className="inline-flex">
        <Check aria-hidden="true" className="size-6" />
        <span className="sr-only">
            <Trans>Yes</Trans>
        </span>
    </span>
);
