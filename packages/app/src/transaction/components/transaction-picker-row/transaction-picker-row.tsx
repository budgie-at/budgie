import { TransactionTypeEnum, UserIconNameEnum, convertFromMicroUnits } from '@budgie/contracts';
import { t } from '@lingui/core/macro';
import { View } from 'react-native';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { Icon } from '../../../@generic/component/icon/icon';
import { HapticPressFeedbackEnum } from '../../../@generic/enum/haptic-press-feedback.enum';
import { useIsAccessibilityTextSize } from '../../../@generic/hook/use-is-accessibility-text-size.hook';
import { useProtectedAmountLabel } from '../../../@generic/hook/use-protected-amount-label.hook';
import { useFormatDate } from '../../../i18n/hook/use-format-date.hook';
import { TransactionListRowPositionEnum } from '../../enum/transaction-list-row-position.enum';
import { TransactionPickerRowContent } from '../transaction-picker-row-content/transaction-picker-row-content';
import { TransactionRowSurface } from '../transaction-row-surface/transaction-row-surface';

import type { TransactionPickerItemInterface } from '../../interface/transaction-picker-item.interface';

interface Props {
    readonly item: TransactionPickerItemInterface;
    readonly position?: TransactionListRowPositionEnum;
    readonly isSelected?: boolean;
    readonly onPress?: (item: TransactionPickerItemInterface) => void;
    readonly testID?: string;
}

const NORMAL_TEXT_INSET = 52;

export const TransactionPickerRow = ({ item, position, isSelected = false, onPress, testID }: Props) => {
    const { formatMonthAndDayWithTime } = useFormatDate();
    const protectAmount = useProtectedAmountLabel();
    const largeText = useIsAccessibilityTextSize();
    const separatorInset = largeText ? 12 : NORMAL_TEXT_INSET;
    const selectionSize = largeText ? 32 : 24;
    const signedAmount = `${item.type === TransactionTypeEnum.INCOME ? '+' : ''}${protectAmount(convertFromMicroUnits(item.amount), item.currencySymbol)}`;
    const title = isNotEmptyString(item.title) ? item.title : t`No title`;
    const checkStyle = { width: selectionSize };
    const selection = isDefined(onPress) ? (
        <View style={checkStyle}>
            {isSelected ? <Icon icon={UserIconNameEnum.Check} size={selectionSize} className="text-positive-action" /> : null}
        </View>
    ) : null;
    const content = (
        <TransactionPickerRowContent
            item={item}
            title={title}
            date={formatMonthAndDayWithTime(item.operatedAt)}
            amount={signedAmount}
            selection={selection}
            isSelected={isSelected}
        />
    );

    if (!isDefined(onPress)) {
        return (
            <TransactionRowSurface position={position} separatorInset={separatorInset} className="bg-surface-row">
                <View accessible className="px-xl py-xl" testID={testID}>
                    {content}
                </View>
            </TransactionRowSurface>
        );
    }

    const handlePress = () => void onPress(item);
    const accessibilityState = { selected: isSelected };

    return (
        <TransactionRowSurface position={position} separatorInset={separatorInset} className="bg-surface-row">
            <HapticPressable
                pressedScale={1}
                className="px-xl py-xl active:opacity-70"
                onPress={handlePress}
                pressFeedback={HapticPressFeedbackEnum.SELECTION}
                testID={testID}
                accessibilityRole="radio"
                accessibilityState={accessibilityState}
            >
                {content}
            </HapticPressable>
        </TransactionRowSurface>
    );
};
