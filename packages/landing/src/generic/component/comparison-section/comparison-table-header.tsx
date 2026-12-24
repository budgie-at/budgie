import { Trans } from '@lingui/react/macro';

export const ComparisonTableHeader = () => (
    <thead>
        <tr className="border-b border-border">
            <th scope="col" className="text-left px-2 py-4 sm:p-4 font-medium text-muted-foreground">
                <Trans>Feature</Trans>
            </th>

            <th scope="col" className="w-18 px-1 py-4 text-center sm:w-auto sm:p-4">
                <div className="inline-flex items-center gap-2 px-1.5 py-1 rounded-full bg-primary text-sm text-primary-foreground font-bold sm:px-4 sm:py-2 sm:text-base">
                    <Trans>Budgie</Trans>
                </div>
            </th>

            <th scope="col" className="w-20 px-1 py-4 text-center text-xs font-medium text-muted-foreground sm:w-auto sm:p-4 sm:text-base">
                <Trans>Cloud Apps</Trans>
            </th>
        </tr>
    </thead>
);
