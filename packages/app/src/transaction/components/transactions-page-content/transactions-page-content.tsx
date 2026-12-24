import { Activity, Suspense, useState } from 'react';
import { View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';

import { TransactionsPageChrome } from '../../../@generic/component/transactions-page-chrome/transactions-page-chrome';
import { useVibration } from '../../../@generic/hook/use-vibration.hook';
import { tabSwipeGesture } from '../../../@generic/utils/tab-swipe-gesture.util';
import { LazyRecurringPane } from '../../../recurring/components/lazy-recurring-pane/lazy-recurring-pane';
import { TransactionList } from '../transaction-list/transaction-list';

import type { TransactionsTabType } from '../../../@generic/type/transactions-tab.type';

interface Props {
    readonly activeTab: TransactionsTabType;
    readonly tabs: readonly TransactionsTabType[];
    readonly onChangeTab: (tab: TransactionsTabType) => void;
}

export const TransactionsPageContent = ({ activeTab, tabs, onChangeTab }: Props) => {
    const [hasVisitedRecurring, setHasVisitedRecurring] = useState(activeTab === 'recurring');
    const [, , hapticSelection] = useVibration();
    const swipeGesture = tabSwipeGesture({ tabs, activeTab, onChangeTab, onSwipeChange: hapticSelection });

    const isTransactionsTab = activeTab === 'transactions';
    if (!isTransactionsTab && !hasVisitedRecurring) {
        setHasVisitedRecurring(true);
    }
    const transactionsActivityMode = isTransactionsTab ? 'visible' : 'hidden';
    const recurringActivityMode = isTransactionsTab ? 'hidden' : 'visible';

    return (
        <GestureDetector gesture={swipeGesture}>
            <View className="flex-1">
                <Activity mode={transactionsActivityMode}>
                    <TransactionsPageChrome activeTab={activeTab} onChangeTab={onChangeTab}>
                        <TransactionList />
                    </TransactionsPageChrome>
                </Activity>

                {hasVisitedRecurring ? (
                    <Activity mode={recurringActivityMode}>
                        <TransactionsPageChrome activeTab={activeTab} onChangeTab={onChangeTab}>
                            <Suspense fallback={null}>
                                <LazyRecurringPane />
                            </Suspense>
                        </TransactionsPageChrome>
                    </Activity>
                ) : null}
            </View>
        </GestureDetector>
    );
};
