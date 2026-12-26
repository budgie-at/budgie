import type { ReactNode } from 'react';

interface Props {
    readonly children: ReactNode;
    readonly color: string;
    readonly value: ReactNode;
}

export const StoryLegendRow = ({ children, color, value }: Props) => {
    const coinStyle = { borderColor: color };

    return (
        <li>
            <span aria-hidden="true" className="story-legend-coin" style={coinStyle} />
            <span>{children}</span>
            <span className="story-legend-share">{value}</span>
        </li>
    );
};
