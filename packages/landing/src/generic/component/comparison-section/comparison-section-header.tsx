import { Trans } from '@lingui/react/macro';

import { StoreButtons } from '../store-buttons/store-buttons';

export const ComparisonSectionHeader = () => (
    <div className="section-split-head">
        <h2 className="text-2xl md:text-4xl font-bold tracking-tight text-balance">
            <Trans>Budgie vs cloud budgeting apps</Trans>
        </h2>

        <p className="mt-3 text-base md:text-lg text-muted-foreground text-pretty">
            <Trans>A side-by-side look at how Budgie compares to cloud budgeting apps.</Trans>
        </p>

        <p className="mt-3 text-sm text-muted-foreground text-pretty">
            <Trans>Cloud Apps include YNAB, Emma, Snoop, and similar services that store your data in their cloud.</Trans>
        </p>

        <StoreButtons className="mt-8 hidden xl:flex" />
    </div>
);
