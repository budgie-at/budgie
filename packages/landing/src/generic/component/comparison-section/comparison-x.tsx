import { Trans } from '@lingui/react/macro';
import { X } from 'reicon-react';

export const ComparisonX = () => (
    <div className="relative inline-flex items-center justify-center size-8 rounded-full bg-red-100 dark:bg-red-900/30">
        <X aria-hidden="true" className="size-5 text-red-600" />
        <span className="sr-only">
            <Trans>No</Trans>
        </span>
    </div>
);
