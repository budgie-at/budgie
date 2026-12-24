import type { ReactNode } from 'react';

interface Props {
    readonly concern: ReactNode;
    readonly rival: ReactNode;
    readonly budgie: ReactNode;
}

export const FeaturePageComparisonTableRow = ({ concern, rival, budgie }: Props) => (
    <tr>
        <th className="p-3 text-left font-medium" scope="row">
            {concern}
        </th>
        <td className="p-3">{rival}</td>
        <td className="p-3">{budgie}</td>
    </tr>
);
