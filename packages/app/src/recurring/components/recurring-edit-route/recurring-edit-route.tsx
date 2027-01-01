import { useAtomValue } from '@effect/atom-react/Hooks';
import { startOfDay } from 'date-fns/startOfDay';

import { useToday } from '../../../@generic/hook/use-today.hook';
import { defaultInstrumentAtom } from '../../../settings/constants/settings-atoms.constant';
import { RecurringFormModeEnum } from '../../enum/recurring-form-mode.enum';
import { buildRecurringFormValuesFromSeries } from '../../utils/build-recurring-form-values-from-series.util';
import { RecurringDetailGuard } from '../recurring-detail-guard/recurring-detail-guard';
import { RecurringSeriesFormScreen } from '../recurring-series-form-screen/recurring-series-form-screen';

export const RecurringEditRoute = () => {
    const defaultInstrument = useAtomValue(defaultInstrumentAtom);
    const now = startOfDay(useToday());

    return (
        <RecurringDetailGuard>
            {detail => {
                const target = {
                    mode: RecurringFormModeEnum.EDIT,
                    seriesId: detail.series.id,
                    source: detail.series.source,
                    anchorDate: detail.anchorDate
                } as const;

                return (
                    <RecurringSeriesFormScreen
                        target={target}
                        initialValues={buildRecurringFormValuesFromSeries(detail, defaultInstrument.id, now)}
                    />
                );
            }}
        </RecurringDetailGuard>
    );
};
