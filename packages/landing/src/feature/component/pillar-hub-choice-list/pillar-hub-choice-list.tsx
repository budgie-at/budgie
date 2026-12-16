import { PillarHubChoiceListItem } from '../pillar-hub-choice-list-item/pillar-hub-choice-list-item';

import type { ReactNode } from 'react';

interface Props {
    readonly children: ReactNode;
}

const PillarHubChoiceListRoot = ({ children }: Props) => <dl className="choice-list">{children}</dl>;

export const PillarHubChoiceList = Object.assign(PillarHubChoiceListRoot, {
    Item: PillarHubChoiceListItem
});
