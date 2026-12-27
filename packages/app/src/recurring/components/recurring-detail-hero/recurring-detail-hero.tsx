import { RecurringSeriesKindEnum, convertFromMicroUnits } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { cva } from 'class-variance-authority';
import { Text, View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { HeaderHandoffFade } from '../../../@generic/component/header-handoff-fade/header-handoff-fade';
import { useProtectedAmountLabel } from '../../../@generic/hook/use-protected-amount-label.hook';
import { useFormatDate } from '../../../i18n/hook/use-format-date.hook';
import { defaultInstrumentAtom } from '../../../settings/constants/settings-atoms.constant';
import { useRecurringDueLabel } from '../../hook/use-recurring-due-label.hook';
import { useRecurringScheduleDescription } from '../../hook/use-recurring-schedule-description.hook';
import { RecurringDetailSelector } from '../recurring-detail-content/recurring-detail.selector';
import { RecurringMerchantTile } from '../recurring-merchant-tile/recurring-merchant-tile';

import type { RecurringSeriesListItemInterface } from '@budgie/recurring';
import type { LayoutChangeEvent } from 'react-native';

interface Props {
    readonly series: RecurringSeriesListItemInterface;
    readonly now: Date;
    readonly anchorDate: Date;
    readonly onTitleLayout: (event: LayoutChangeEvent) => void;
}

const amountVariants = cva('text-center text-[44px] font-bold leading-[52px] tracking-[-1px] tabular-nums', {
    variants: { kind: { [RecurringSeriesKindEnum.EXPENSE]: 'text-primary', [RecurringSeriesKindEnum.INCOME]: 'text-positive-strong' } }
});

const continuousCorners = { borderCurve: 'continuous' as const };

export const RecurringDetailHero = ({ series, now, anchorDate, onTitleLayout }: Props) => {
    const { t } = useLingui();
    const defaultInstrument = useAtomValue(defaultInstrumentAtom);
    const protectAmount = useProtectedAmountLabel();
    const getScheduleDescription = useRecurringScheduleDescription();
    const getDueLabel = useRecurringDueLabel();
    const { formatMonthAndDayAndOptionalYear } = useFormatDate();
    const amount = protectAmount(convertFromMicroUnits(series.amount), defaultInstrument.symbol);
    const nextDateLabel = isDefined(series.nextDate)
        ? (getDueLabel(series.nextDate, now) ?? formatMonthAndDayAndOptionalYear(series.nextDate))
        : null;
    const statusLabel = isDefined(nextDateLabel) ? t`Next payment · ${nextDateLabel}` : t`No upcoming payment`;
    const meta = [series.categoryTitle, getScheduleDescription(series, anchorDate)].filter(isDefined).join(' · ');

    return (
        <View className="items-center pt-3xl">
            <HeaderHandoffFade>
                <RecurringMerchantTile title={series.title} size={72} />
            </HeaderHandoffFade>
            <HeaderHandoffFade className="mt-xl" onLayout={onTitleLayout}>
                <Text className="text-center text-[22px] font-semibold leading-[28px] text-primary" selectable>
                    {series.title}
                </Text>
            </HeaderHandoffFade>
            <HeaderHandoffFade className="mt-2xl">
                <Text
                    adjustsFontSizeToFit
                    numberOfLines={1}
                    minimumFontScale={0.6}
                    className={amountVariants({ kind: series.kind })}
                    testID={RecurringDetailSelector.Amount}
                    selectable
                >
                    {amount}
                </Text>
            </HeaderHandoffFade>
            <HeaderHandoffFade className="mt-xs">
                <Text className="text-center text-[15px] text-secondary-foreground">{meta}</Text>
            </HeaderHandoffFade>
            <View className="mt-xl mb-sm rounded-full bg-grouped-surface-row px-xl py-sm" style={continuousCorners}>
                <Text className="text-[14px] font-semibold text-primary">{statusLabel}</Text>
            </View>
        </View>
    );
};
