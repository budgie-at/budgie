import { STAGE_CATEGORIES } from '../../constant/stage-categories.constant';
import { StoryLegendRow } from '../story-legend-row/story-legend-row';

import type { ReactNode } from 'react';

interface Props {
    readonly names: readonly ReactNode[];
}

export const StoryLegend = ({ names }: Props) => (
    <ul className="story-legend">
        {STAGE_CATEGORIES.map(({ color, share }, index) => (
            <StoryLegendRow color={color} key={color} value={`${Math.round(share * 100)}%`}>
                {names[index]}
            </StoryLegendRow>
        ))}
    </ul>
);
