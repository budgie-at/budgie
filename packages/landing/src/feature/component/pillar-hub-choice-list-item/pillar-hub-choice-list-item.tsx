import type { PillarHubChoiceToneEnum } from '../../enum/pillar-hub-choice-tone.enum';
import type { ReactNode } from 'react';

interface Props {
    readonly title: ReactNode;
    readonly state: ReactNode;
    readonly tone: PillarHubChoiceToneEnum;
    readonly children: ReactNode;
}

export const PillarHubChoiceListItem = ({ title, state, tone, children }: Props) => (
    <div className="choice-list-item">
        <dt className="choice-list-term">
            <span className="font-semibold">{title}</span>
            <span className="choice-list-state" data-tone={tone}>
                {state}
            </span>
        </dt>
        <dd className="choice-list-detail">{children}</dd>
    </div>
);
