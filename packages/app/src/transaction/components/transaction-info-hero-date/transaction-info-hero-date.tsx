import { Text, useWindowDimensions } from 'react-native';

import { HeaderHandoffFade } from '../../../@generic/component/header-handoff-fade/header-handoff-fade';
import { useI18nContext } from '../../../i18n/context/i18n.context';
import { useFormatDate } from '../../../i18n/hook/use-format-date.hook';
import { TRANSACTION_INFO_MAX_FONT_SCALE } from '../../constant/transaction-info-max-font-scale.constant';
import { TRANSACTION_INFO_STACKED_FONT_SCALE } from '../../constant/transaction-info-stacked-font-scale.constant';

interface Props {
    readonly operatedAt: Date;
}

export const TransactionInfoHeroDate = ({ operatedAt }: Props) => {
    const { fontScale } = useWindowDimensions();
    const { intl } = useI18nContext();
    const { formatWeekdayAndDateWithTime, formatDayAndMonthAndYear } = useFormatDate();
    const largeText = fontScale > TRANSACTION_INFO_STACKED_FONT_SCALE;
    const date = largeText
        ? `${formatDayAndMonthAndYear(operatedAt)}\n${intl.formatDate(operatedAt, { hour: '2-digit', minute: '2-digit', hourCycle: 'h24' })}`
        : formatWeekdayAndDateWithTime(operatedAt);

    return (
        <HeaderHandoffFade className="mt-sm">
            <Text
                maxFontSizeMultiplier={TRANSACTION_INFO_MAX_FONT_SCALE}
                className="text-[15px] leading-[20px] text-transaction-detail-secondary text-center"
            >
                {date}
            </Text>
        </HeaderHandoffFade>
    );
};
