import { RecurringSeriesKindEnum, UserIconNameEnum, convertFromMicroUnits, logAndContinue } from '@budgie/contracts';
import { RecurringService } from '@budgie/recurring';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { useRouter } from 'expo-router';

import { DeletableRow } from '../../../@generic/component/deletable-row/deletable-row';
import { useProtectedAmountLabel } from '../../../@generic/hook/use-protected-amount-label.hook';
import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { showActionToast } from '../../../@generic/utils/show-action-toast/show-action-toast';
import { toastOnFailure } from '../../../@generic/utils/toast-on-failure.util';
import { useFormatDate } from '../../../i18n/hook/use-format-date.hook';
import { defaultInstrumentAtom } from '../../../settings/constants/settings-atoms.constant';
import { TransactionInfoRow } from '../../../transaction/components/transaction-info-row/transaction-info-row';
import { RecurringRefreshModeEnum } from '../../enum/recurring-refresh-mode.enum';
import { scheduleRecurringRefresh } from '../../utils/schedule-recurring-refresh.util';
import { RecurringDetailSelector } from '../recurring-detail-content/recurring-detail.selector';

import type { RecurringHistoryItemInterface } from '@budgie/recurring';

interface Props {
    readonly seriesId: number;
    readonly kind: RecurringSeriesKindEnum;
    readonly item: RecurringHistoryItemInterface;
}

const runExcludeRecurringTransaction = (seriesId: number, transactionId: number, onExcluded: () => void, errorMessage: string) =>
    appRuntime.runFork(
        logAndContinue(
            Effect.gen(function* () {
                const recurringService = yield* RecurringService;
                yield* recurringService.excludeTransaction(seriesId, transactionId);
                yield* scheduleRecurringRefresh(RecurringRefreshModeEnum.RECENT);
                onExcluded();
            }).pipe(toastOnFailure(errorMessage))
        )
    );

export const RecurringDetailHistoryRow = ({ seriesId, kind, item }: Props) => {
    const { t } = useLingui();
    const router = useRouter();
    const defaultInstrument = useAtomValue(defaultInstrumentAtom);
    const protectAmount = useProtectedAmountLabel();
    const { formatWeekdayAndDay } = useFormatDate();
    const { transactionId } = item;
    const pathname = kind === RecurringSeriesKindEnum.INCOME ? '/transactions/[id]/income' : '/transactions/[id]/expense';

    const handleOpen = () => void router.push({ pathname, params: { id: String(transactionId) } });

    const handleUndo = () => {
        appRuntime.runFork(
            logAndContinue(
                Effect.flatMap(RecurringService, service => service.addTransaction(seriesId, transactionId)).pipe(
                    Effect.andThen(scheduleRecurringRefresh(RecurringRefreshModeEnum.RECENT)),
                    toastOnFailure(t`Could not update recurring payment.`)
                )
            )
        );
    };

    const handleExclude = () => {
        runExcludeRecurringTransaction(
            seriesId,
            transactionId,
            () => void showActionToast(t`Removed from this series`, { label: t`Undo`, onPress: handleUndo }),
            t`Could not update recurring payment.`
        );
    };

    return (
        <DeletableRow id={transactionId} onDelete={handleExclude} label={t`Not part of this`}>
            <TransactionInfoRow
                icon={UserIconNameEnum.CircleCheck}
                value={formatWeekdayAndDay(item.operatedAt)}
                trailing={protectAmount(convertFromMicroUnits(item.amount), defaultInstrument.symbol)}
                testID={RecurringDetailSelector.HistoryRow(transactionId)}
                onPress={handleOpen}
            />
        </DeletableRow>
    );
};
