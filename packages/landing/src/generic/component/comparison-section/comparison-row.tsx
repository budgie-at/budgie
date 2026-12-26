import { ComparisonCheck } from './comparison-check';
import { ComparisonX } from './comparison-x';

import type { ReactNode } from 'react';

interface Props {
    feature: ReactNode;
    budgie: boolean;
    others: boolean;
}

export const ComparisonRow = ({ feature, budgie, others }: Props) => (
    <tr className="border-b border-border/50 hover:bg-muted/30 transition-colors">
        <th className="px-2 py-4 text-left text-sm font-medium sm:p-4 sm:text-base" scope="row">
            {feature}
        </th>

        <td className="comparison-own px-1 py-4 text-center sm:p-4">{budgie ? <ComparisonCheck /> : <ComparisonX />}</td>

        <td className="px-1 py-4 text-center text-muted-foreground sm:p-4">{others ? <ComparisonCheck /> : <ComparisonX />}</td>
    </tr>
);
