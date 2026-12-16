import { Trans } from '@lingui/react/macro';
import { Check } from 'reicon-react';

export const ComparisonCheck = () => (
    <div className="relative inline-flex items-center justify-center size-8 rounded-full bg-green-100 dark:bg-green-900/30">
        <Check aria-hidden="true" className="size-5 text-green-600" />
        <span className="sr-only">
            <Trans>Yes</Trans>
        </span>
    </div>
);
