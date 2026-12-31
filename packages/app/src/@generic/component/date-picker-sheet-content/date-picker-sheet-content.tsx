import { useLingui } from '@lingui/react/macro';
import { useState } from 'react';

import { DatePickerModalSelector } from '../../../app/date-picker-modal.selector';
import { MORPHING_SHEET_DESTINATION_HEIGHT_RATIO } from '../../constant/morphing-sheet-height-ratio.constant';
import { useMorphingSheetCommit } from '../../hook/use-morphing-sheet-commit.hook';
import { SingleDatePicker } from '../date-picker/single-date-picker';
import { ScrollableSheetCard } from '../scrollable-sheet-card/scrollable-sheet-card';
import { SheetHeaderAction } from '../sheet-header-action/sheet-header-action';
import { SheetTitleRow } from '../sheet-title-row/sheet-title-row';

interface Props {
    readonly initialDate: Date;
    readonly onCommit: (date: Date) => void;
}

export const DatePickerSheetContent = ({ initialDate, onCommit }: Props) => {
    const { t } = useLingui();
    const [selectedDate, setSelectedDate] = useState(initialDate);
    const commitDate = useMorphingSheetCommit(onCommit);
    const handleDone = () => void commitDate(selectedDate);

    return (
        <ScrollableSheetCard
            header={
                <SheetTitleRow
                    title={t`Date`}
                    trailing={<SheetHeaderAction label={t`Done`} onPress={handleDone} testID={DatePickerModalSelector.Done} />}
                />
            }
            ratio={MORPHING_SHEET_DESTINATION_HEIGHT_RATIO}
        >
            <SingleDatePicker date={selectedDate} onChange={setSelectedDate} />
        </ScrollableSheetCard>
    );
};
