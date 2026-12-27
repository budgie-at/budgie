import { View } from 'react-native';

import { useScreenChrome } from '@rnw-community/react-native-screen-chrome';

import { TransactionInfoCompactLine } from '../../../transaction/components/transaction-info-compact-line/transaction-info-compact-line';

import type { DerivedValue } from 'react-native-reanimated';

interface Props {
    readonly title: string;
    readonly range: DerivedValue<readonly [number, number]>;
}

const Z_INDEX_STYLE = { zIndex: 4 };

export const RecurringDetailNavTitle = ({ title, range }: Props) => {
    const { config } = useScreenChrome();
    const rowStyle = { height: config.headerHeight };

    return (
        <View
            className="absolute inset-x-0 top-0 px-[96px] pt-safe"
            style={Z_INDEX_STYLE}
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
        >
            <View className="justify-center" style={rowStyle}>
                <TransactionInfoCompactLine range={range} className="text-[17px] leading-[21px]">
                    {title}
                </TransactionInfoCompactLine>
            </View>
        </View>
    );
};
