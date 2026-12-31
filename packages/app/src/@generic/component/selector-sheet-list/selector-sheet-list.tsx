import { MORPHING_SHEET_DESTINATION_HEIGHT_RATIO } from '../../constant/morphing-sheet-height-ratio.constant';
import { GroupedListSection } from '../grouped-list-section/grouped-list-section';
import { ScrollableSheetCard } from '../scrollable-sheet-card/scrollable-sheet-card';
import { SheetTitleRow } from '../sheet-title-row/sheet-title-row';

import type { ReactNode } from 'react';

interface Props {
    readonly title: string;
    readonly children: ReactNode;
}

export const SelectorSheetList = ({ title, children }: Props) => (
    <ScrollableSheetCard header={<SheetTitleRow title={title} />} ratio={MORPHING_SHEET_DESTINATION_HEIGHT_RATIO} contentClassName="px-3xl">
        <GroupedListSection>{children}</GroupedListSection>
    </ScrollableSheetCard>
);
