import { Text, View } from 'react-native';

import { getCachedDateTimeFormat } from '../../../@generic/utils/date/get-cached-date-time-format.util';
import { useLocaleInfo } from '../../../i18n/hook/use-locale-info.hook';
import { RecurringCalendarSelector } from '../recurring-calendar-content/recurring-calendar.selector';

interface Props {
    readonly date: Date;
}

export const RecurringCalendarWeekday = ({ date }: Props) => {
    const { languageTag } = useLocaleInfo();
    const fullLabel = getCachedDateTimeFormat(languageTag, { weekday: 'long' }).format(date);
    const label = getCachedDateTimeFormat(languageTag, { weekday: 'narrow' }).format(date);

    return (
        <View className="h-[25px] flex-1 items-center justify-center">
            <Text
                testID={RecurringCalendarSelector.Weekday(date.getDay())}
                accessibilityLabel={fullLabel}
                maxFontSizeMultiplier={1.3}
                className="text-[12px] font-semibold text-secondary-foreground uppercase"
            >
                {label}
            </Text>
        </View>
    );
};
