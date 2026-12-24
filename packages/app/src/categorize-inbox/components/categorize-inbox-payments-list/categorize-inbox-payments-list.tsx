import { AnimatedLegendList } from '@legendapp/list/reanimated';
import { Trans } from '@lingui/react/macro';
import { Text, View } from 'react-native';
import { useResolveClassNames } from 'uniwind';

import { useBottomChromeInset, useScreenChrome, useScreenChromeScrollProps } from '@rnw-community/react-native-screen-chrome';

import { TransactionRowSurface } from '../../../transaction/components/transaction-row-surface/transaction-row-surface';
import { CategorizeInboxPaymentItemKindEnum } from '../../enum/categorize-inbox-payment-item-kind.enum';
import { buildCategorizeInboxPaymentsData } from '../../utils/build-categorize-inbox-payments-data.util';
import { CategorizeInboxClusterRow } from '../categorize-inbox-cluster-row/categorize-inbox-cluster-row';
import { CategorizeInboxPaymentsMonthHeader } from '../categorize-inbox-payments-month-header/categorize-inbox-payments-month-header';
import { CategorizeInboxPaymentsSelectAll } from '../categorize-inbox-payments-select-all/categorize-inbox-payments-select-all';
import { CategorizeInboxPaymentsSummary } from '../categorize-inbox-payments-summary/categorize-inbox-payments-summary';

import type { CategorizeInboxPaymentListItemType } from '../../interface/categorize-inbox-payment-list-item.type';
import type { CategorizeInboxClusterInterface } from '@budgie/categorization';
import type { LegendListRenderItemProps } from '@legendapp/list/react-native';

interface Props {
    readonly cluster: CategorizeInboxClusterInterface;
}

const LIST_BOTTOM_CLEARANCE = 32;
const ESTIMATED_ROW_HEIGHT = 52;
const ROW_SEPARATOR_INSET = 64;

const keyExtractor = (item: CategorizeInboxPaymentListItemType): string => item.key;
const getItemType = (item: CategorizeInboxPaymentListItemType): CategorizeInboxPaymentItemKindEnum => item.kind;

export const CategorizeInboxPaymentsList = ({ cluster }: Props) => {
    const { config } = useScreenChrome();
    const { chromeHeight } = useBottomChromeInset();
    const horizontalInset = useResolveClassNames('px-5xl');

    const { displayTitle } = cluster;
    const items = buildCategorizeInboxPaymentsData(cluster.rows);
    const scrollProps = useScreenChromeScrollProps({
        contentInsetTop: config.headerHeight,
        contentInsetBottom: chromeHeight + LIST_BOTTOM_CLEARANCE,
        contentContainerStyle: horizontalInset
    });

    const renderItem = ({ item }: LegendListRenderItemProps<CategorizeInboxPaymentListItemType>) =>
        item.kind === CategorizeInboxPaymentItemKindEnum.MONTH_HEADER ? (
            <TransactionRowSurface position={item.position} separatorInset={0} className="bg-surface-row">
                <CategorizeInboxPaymentsMonthHeader group={item.group} />
            </TransactionRowSurface>
        ) : (
            <TransactionRowSurface position={item.position} separatorInset={ROW_SEPARATOR_INSET} className="bg-surface-row">
                <CategorizeInboxClusterRow row={item.row} displayTitle={displayTitle} />
            </TransactionRowSurface>
        );

    const header = (
        <View>
            <CategorizeInboxPaymentsSummary cluster={cluster} />
            <Text className="text-secondary-foreground px-3xl pb-xl text-[13px] leading-[17px]">
                <Trans>Unselected payments stay in your inbox.</Trans>
            </Text>
            <CategorizeInboxPaymentsSelectAll cluster={cluster} />
        </View>
    );

    return (
        <AnimatedLegendList
            {...scrollProps}
            data={items}
            keyExtractor={keyExtractor}
            getItemType={getItemType}
            renderItem={renderItem}
            estimatedItemSize={ESTIMATED_ROW_HEIGHT}
            extraData={displayTitle}
            ListHeaderComponent={header}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            recycleItems
        />
    );
};
